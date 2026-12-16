// Runs under `claude plugin test`: the mod runs the lead's `game watch --lead` and hands its lines to the lead (ORCA-1338).
import { describe, expect, mock } from 'claude-code/testing'
import { test } from './test-budget'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'
import { LEAD_WATCH_HIDDEN_HEAD, LEAD_WATCH_RUN_BY_MOD } from '../hooks/lead-watch-lines'
import { SCENE_TICK_MS } from '../hooks/scene'

const STATE = {
  config: { mode: 'on', scene: 'quest', hud: true, rewards: true, render: 'classic' },
  warnings: [],
  worktree: { id: 'wt-1', path: '/w', branch: 'main', displayName: 'main' },
  agents: [],
  review: null,
  workItem: null,
  links: [],
  lead: { autostart: false, cap: 3 },
  role: 'lead'
}

const REPORT =
  'report worker_done ORCA-12 PR #12@1a2b3c4d5e success, claims 1 unit "PR #12 ready" read: msg_1'
const ALERT = 'alert Merlin (ORCA-9) is idle with no PR'
const QUESTION = 'report question ORCA-41 "may I run local E2E on m1?" read: relay_a018cf561db4'
// Ends the fake watch, as Orca ends the CLI once the mod lets go of it.
const EXIT = Symbol('exit')

type World = {
  state: Record<string, unknown>
  isStarted: boolean
  draft: string
  /** The lead watch ends at once, as a CLI without `--lead` does. */
  isWatchBroken?: boolean
  /** A plugin above refuses the mod's hidden rows. */
  isAppendDenied?: boolean
  /** How many of the mod's next prompts the engine drops. */
  drops?: number
  /** Claude Code never answers the mod's read of the prompt box (ORCA-1762). */
  isReadHung?: boolean
  /** How many of the mod's next prompts Claude Code never answers (ORCA-1762). */
  hungSubmits?: number
  /** What a Bash call prints, as `game lead` prints the rules. */
  stdout?: string
}

type EveryHook = (s: unknown, e: { ms: number }, next: unknown) => unknown

// Why: each fake watch is one hook call on the engine's 10 s real-time budget, and the scene's
// 120 ms repaint made a mock minute cost ~2.5 s here and ~5 s on Windows, so a watch was cut (ORCA-1771).
const withSceneRepaintPerMinute = (on: On): On => {
  const register = on as unknown as (event: string, ...rest: unknown[]) => unknown
  return ((event: string, ...rest: unknown[]) => {
    const hook = rest.at(-1) as EveryHook
    return event === 'clock.every'
      ? register(event, ...rest.slice(0, -1), ((s, e, next) =>
          hook(s, e.ms === SCENE_TICK_MS ? { ...e, ms: 60_000 } : e, next)) satisfies EveryHook)
      : register(event, ...rest)
  }) as unknown as On
}

const start = async ($: Engine, on: On, world: World) => {
  const clock = mock.clock(withSceneRepaintPerMinute(on))
  /** What the lead's model reads with each prompt: the hidden rows appended ahead of it, else its text. */
  const prompts: string[] = []
  /** What the lead's transcript shows of each prompt. */
  const shown: string[] = []
  let rows: string[] = []
  const spawned: string[][] = []
  const envs: (Record<string, string> | undefined)[] = []
  const ran: string[] = []
  const lines: (string | typeof EXIT)[] = []
  let wake: (() => void) | null = null
  const fleetLines: string[] = []
  let fleetWake: (() => void) | null = null
  const store = new Map<string, unknown>(world.isStarted ? [['lead-started-sessions', ['s1']]] : [])
  mock.env(on, { ORCA_GAME_CLI: '/opt/orca/bin/orca', ORCA_GAME_LOCALE: 'en' })
  on('session.start', ($s, e) => ({ cwd: e.cwd }))
  on('session.cwd', () => ({ value: '/w' }))
  on('session.root', () => ({ value: '/w' }))
  on('session.id', () => ({ value: 's1' }))
  on('store.get', ($s, e) => ({ value: store.get(String(Reflect.get(e, 'key'))) }) as never)
  on('store.set', ($s, e) => {
    store.set(String(Reflect.get(e, 'key')), Reflect.get(e, 'value'))
    return { value: undefined }
  })
  on('ui.toast', () => ({ value: undefined }))
  on('ui.status', () => ({ value: undefined }))
  on('ui.render', () => ({ type: 'Text', props: {}, children: [] }) as never)
  on('command.run', () => ({ text: '' }) as never)
  on('turn.start', (_$, e) => ({ turnId: e.turnId }))
  on('turn.complete', () => ({ text: '' }))
  on('classic.SessionStart', () => ({}))
  on('prompt.read', () =>
    world.isReadHung === true
      ? new Promise<never>(() => {})
      : { value: { text: world.draft, cursor: world.draft.length } }
  )
  const appended: string[] = []
  on('prompt.submit', ($s, e) => {
    if ((world.hungSubmits ?? 0) > 0) {
      world.hungSubmits = (world.hungSubmits ?? 0) - 1
      return new Promise<never>(() => {})
    }
    if ((world.drops ?? 0) > 0) {
      world.drops = (world.drops ?? 0) - 1
      return { drop: 'busy' }
    }
    prompts.push(rows.length === 0 ? e.text : rows.join('\n'))
    rows = []
    shown.push(e.text)
    return { text: e.text }
  })
  on('session.append', ($s, e, next) => {
    if (world.isAppendDenied === true) {
      return { deny: 'no rows' }
    }
    const row = e.message.content.map((block) => Reflect.get(block, 'text')).join('')
    rows.push(row)
    appended.push(row)
    return next(e)
  })
  on('tool.call', ($s, e) => {
    ran.push(String(Reflect.get(e, 'command')))
    return { result: { stdout: world.stdout ?? '', stderr: '' }, text: world.stdout ?? '' } as never
  })
  on('process.run', () => ({
    value: {
      exitCode: 0,
      stdout: JSON.stringify(world.state),
      stderr: '',
      isStdoutTruncated: false,
      isStderrTruncated: false
    }
  }))
  on('process.spawn', async function* (_$, e) {
    spawned.push([...e.argv])
    if (e.argv.includes('--lead')) {
      envs.push(e.env)
    }
    if (!e.argv.includes('--lead')) {
      // The fleet watch: quiet until the test pushes a change.
      for (;;) {
        const line = fleetLines.shift()
        if (line !== undefined) {
          yield { stream: 'stdout' as const, text: line }
          continue
        }
        await new Promise<void>((resolve) => {
          fleetWake = resolve
        })
      }
    }
    if (world.isWatchBroken === true) {
      yield { stream: 'stderr' as const, text: 'Unknown flag: --lead\n' }
      return { value: { code: 1, signal: null } }
    }
    for (;;) {
      const line = lines.shift()
      if (line === EXIT) {
        return { value: { code: 0, signal: null } }
      }
      if (line !== undefined) {
        yield { stream: 'stdout' as const, text: line }
        continue
      }
      await new Promise<void>((resolve) => {
        wake = resolve
      })
    }
  })
  await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/w' })
  await clock.settle()
  const print = async (text: string) => {
    lines.push(text)
    wake?.()
    await clock.settle()
  }
  /** Orca pushes a fleet change, as it does when another pane takes the lead or gives it back. */
  const push = async () => {
    fleetLines.push('fleet changed\n')
    fleetWake?.()
    await clock.advance(1000)
    await clock.settle()
  }
  // Why: a hook never sees its abort signal, so a fake watch the mod let go would run on.
  const exit = async () => {
    lines.push(EXIT)
    wake?.()
    await clock.settle()
  }
  const leadWatches = () => spawned.filter((argv) => argv.includes('--lead'))
  return { clock, prompts, shown, appended, ran, print, push, exit, leadWatches, envs }
}

const TURN_END = { turnId: 't1', answer: 'Done.', reason: 'completed', isAborted: false } as never

const ABOVE_PROMPT = {
  plugin: 'orca-game',
  surface: 'terminal',
  component: 'AbovePrompt',
  viewport: { columns: 124, rows: 40, isFullscreen: true },
  props: {
    hasSurvey: false,
    isCollapsed: false,
    isWorking: false,
    maxRows: 8,
    bodyColumns: 120,
    scroll: { offset: 0, bodyRows: 7 },
    view: {}
  }
} as const

/** Moves the mock clock in 15 s steps, as the mod's own rechecks do. */
const wait = async (
  lead: { clock: { advance: (ms: number) => Promise<void>; settle: () => Promise<void> } },
  ms: number
) => {
  for (let left = ms; left > 0; left -= 15_000) {
    await lead.clock.advance(Math.min(15_000, left))
    await lead.clock.settle()
  }
}

describe("the lead's watch, run by the mod", () => {
  test('hands a report and an alert to an idle lead as one prompt', async ($, on) => {
    const lead = await start($, on, { state: STATE, isStarted: true, draft: '' })
    expect(lead.leadWatches()).toEqual([['/opt/orca/bin/orca', 'game', 'watch', '--lead']])

    await lead.print(`${REPORT}\n${ALERT}\nnot a line for the lead\n`)
    await lead.clock.advance(2000)
    await lead.clock.settle()

    expect(lead.prompts).toHaveLength(1)
    expect(lead.prompts[0]).toContain(REPORT)
    expect(lead.prompts[0]).toContain(ALERT)
    expect(lead.prompts[0]).not.toContain('not a line for the lead')
  })

  test("shows the person one line per delivery and hands the lines to the lead's model as context (ORCA-1696)", async ($, on) => {
    const lead = await start($, on, { state: STATE, isStarted: true, draft: '' })

    await lead.print(`${REPORT}\n${ALERT}\n${ALERT.replace('ORCA-9', 'ORCA-10')}\n`)
    await lead.clock.advance(2000)
    await lead.clock.settle()

    expect(lead.shown).toEqual(['Orca team: 1 report, 2 alerts'])
    expect(lead.prompts[0]).toMatch(/^Orca: the orca-game mod runs your lead watch/)
    expect(lead.prompts[0]).toContain(REPORT)
    expect(lead.prompts[0]).toContain(ALERT)
  })

  test('shows the lines whole when a plugin refuses the hidden row (ORCA-1696)', async ($, on) => {
    const lead = await start($, on, {
      state: STATE,
      isStarted: true,
      draft: '',
      isAppendDenied: true
    })

    await lead.print(`${REPORT}\n`)
    await lead.clock.advance(2000)
    await lead.clock.settle()

    expect(lead.shown).toHaveLength(1)
    expect(lead.shown[0]).toContain(REPORT)
  })

  test('submits only the count again when its prompt is dropped, never the hidden lines twice (ORCA-1696)', async ($, on) => {
    const lead = await start($, on, { state: STATE, isStarted: true, draft: '', drops: 1 })

    await lead.print(`${REPORT}\n`)
    await lead.clock.advance(2000)
    await lead.clock.settle()
    expect(lead.shown).toEqual([])

    await lead.clock.advance(30_000)
    await lead.clock.settle()
    expect(lead.shown).toEqual(['Orca team: 1 report'])
    expect(lead.appended.filter((row) => row.includes(REPORT))).toHaveLength(1)
  })

  test('opens only the first prompt, and the first after a compaction, with the preamble (ORCA-1664)', async ($, on) => {
    const lead = await start($, on, { state: STATE, isStarted: true, draft: '' })
    const deliver = async (line: string) => {
      await lead.print(`${line}\n`)
      await lead.clock.advance(2000)
      await lead.clock.settle()
    }

    await deliver(ALERT)
    await deliver(REPORT)
    await $.classic.SessionStart({ source: 'compact' } as never)
    await lead.clock.settle()
    await deliver(ALERT)

    expect(lead.prompts).toHaveLength(3)
    expect(lead.prompts[0]).toMatch(/^Orca: the orca-game mod runs your lead watch/)
    expect(lead.prompts[0]?.split('\n').at(-1)).toBe(ALERT)
    expect(lead.prompts[1]).toBe(`${LEAD_WATCH_HIDDEN_HEAD}\n${REPORT}`)
    expect(lead.prompts[2]).toMatch(/^Orca: the orca-game mod runs your lead watch/)
  })

  test('waits for the turn to end before it hands anything over', async ($, on) => {
    const lead = await start($, on, { state: STATE, isStarted: true, draft: '' })
    await $.turn.start({ text: 'Check the queue', turnId: 't1' })

    await lead.print(`${ALERT}\n`)
    await lead.clock.advance(5000)
    await lead.clock.settle()
    expect(lead.prompts).toEqual([])

    await $.turn.complete(TURN_END)
    await lead.clock.advance(2000)
    await lead.clock.settle()
    expect(lead.prompts).toHaveLength(1)
    expect(lead.prompts[0]).toContain(ALERT)
  })

  test('never starts a turn over what the person is typing', async ($, on) => {
    const world: World = { state: STATE, isStarted: true, draft: 'merge #12 when' }
    const lead = await start($, on, world)

    await lead.print(`${ALERT}\n`)
    await lead.clock.advance(20_000)
    await lead.clock.settle()
    expect(lead.prompts).toEqual([])

    world.draft = ''
    await lead.clock.advance(15_000)
    await lead.clock.settle()
    expect(lead.prompts).toHaveLength(1)
  })

  // Why by push, not by the poll: the fake watches idle on the engine's real-time hook budget, which
  // two 65 s polls on the mock clock outran on the Windows runner, so a cut watch restarted (ORCA-1700).
  test('keeps a report across a stop when the state flaps, and hands it over once after the restart', async ($, on) => {
    const world: World = { state: STATE, isStarted: true, draft: '' }
    const lead = await start($, on, world)
    await $.turn.start({ text: 'Check the queue', turnId: 't1' })
    await lead.print(`${REPORT}\n`)

    world.state = { ...STATE, leadElsewhere: { handle: 'term_a' } }
    await lead.push()
    await lead.exit()
    await $.turn.complete(TURN_END)
    await lead.clock.advance(5000)
    await lead.clock.settle()
    expect(lead.prompts).toEqual([])

    world.state = STATE
    await lead.push()
    await lead.clock.advance(5000)
    await lead.clock.settle()
    expect(lead.leadWatches()).toHaveLength(2)
    expect(lead.prompts.filter((one) => one.includes(REPORT))).toHaveLength(1)
  })

  test('refuses a second lead watch the lead arms while its own runs', async ($, on) => {
    const lead = await start($, on, { state: STATE, isStarted: true, draft: '' })
    const answer: unknown = await $.tool
      .call({ tool: 'Monitor', command: '"$ORCA_GAME_CLI" game watch --lead' } as never)
      .catch((error: unknown) => error)
    expect(JSON.stringify(answer)).toContain('already runs `game watch --lead`')
    expect(lead.ran).toEqual([])

    await $.tool.call({ tool: 'Bash', command: 'orca game fleet' } as never)
    expect(lead.ran).toEqual(['orca game fleet'])
  })

  // Why: the lead armed the watch first and stood down only on the refusal, a red error on every start (ORCA-1749).
  test("notes in game lead's result that the mod runs the watch, so the lead never tries to arm one", async ($, on) => {
    const lead = await start($, on, {
      state: STATE,
      isStarted: false,
      draft: '',
      stdout: '# You are the lead of cineco'
    })
    expect(lead.leadWatches()).toEqual([])

    const answer = await $.tool.call({
      tool: 'Bash',
      command: '"$ORCA_GAME_CLI" game lead'
    } as never)
    await lead.clock.settle()

    expect(lead.leadWatches()).toHaveLength(1)
    expect(Reflect.get(answer, 'context')).toEqual([LEAD_WATCH_RUN_BY_MOD])
    expect(LEAD_WATCH_RUN_BY_MOD).toContain('Arm none')
  })

  test("adds no note to game lead's result once the mod gave up on its watch, so the lead arms its own", async ($, on) => {
    const lead = await start($, on, {
      state: STATE,
      isStarted: true,
      draft: '',
      isWatchBroken: true,
      stdout: '# You are the lead of cineco'
    })
    await lead.clock.advance(1000)
    await lead.clock.settle()

    const answer = await $.tool.call({
      tool: 'Bash',
      command: '"$ORCA_GAME_CLI" game lead'
    } as never)

    expect(Reflect.get(answer, 'context')).toBeUndefined()
  })

  test('adds no note when game lead names another pane as the lead', async ($, on) => {
    const lead = await start($, on, {
      state: STATE,
      isStarted: true,
      draft: '',
      stdout: "Not the lead: cineco's lead is live in another pane (term_a)."
    })
    expect(lead.leadWatches()).toHaveLength(1)

    const answer = await $.tool.call({
      tool: 'Bash',
      command: '"$ORCA_GAME_CLI" game lead'
    } as never)

    expect(Reflect.get(answer, 'context')).toBeUndefined()
  })

  test('tells the lead to arm its own watch when the CLI cannot run it, and lets it', async ($, on) => {
    const lead = await start($, on, {
      state: STATE,
      isStarted: true,
      draft: '',
      isWatchBroken: true
    })
    await lead.clock.advance(1000)
    await lead.clock.settle()

    expect(lead.prompts).toHaveLength(1)
    expect(lead.prompts[0]).toContain('could not run your lead watch')
    expect(lead.prompts[0]).toContain('Unknown flag: --lead')
    await lead.clock.advance(60_000)
    expect(lead.leadWatches()).toHaveLength(1)

    await $.tool.call({ tool: 'Monitor', command: '"$ORCA_GAME_CLI" game watch --lead' } as never)
    expect(lead.ran).toEqual(['"$ORCA_GAME_CLI" game watch --lead'])
  })

  test('runs no watch in a session that never became the lead', async ($, on) => {
    const plain = await start($, on, { state: STATE, isStarted: false, draft: '' })
    await plain.clock.advance(30_000)
    expect(plain.leadWatches()).toEqual([])
  })

  test('runs no watch while another pane leads the project', async ($, on) => {
    const former = await start($, on, {
      state: { ...STATE, leadElsewhere: { handle: 'term_a' } },
      isStarted: true,
      draft: ''
    })
    await former.clock.advance(30_000)
    expect(former.leadWatches()).toEqual([])
  })

  // Why: on 2026-12-15 the mod held a watch that read no mail for hours, and nothing told the lead (ORCA-1750).
  test('restarts a watch that ticked and then went silent, says so once, and hands over the held question the new watch brings', async ($, on) => {
    const lead = await start($, on, { state: STATE, isStarted: true, draft: '' })
    await lead.print('tick\n')
    await lead.clock.advance(60_000)
    await lead.clock.settle()
    expect(lead.leadWatches()).toHaveLength(1)

    await lead.clock.advance(60_000)
    await lead.clock.settle()
    expect(lead.leadWatches()).toHaveLength(2)

    // The member's resumed ask is the same question: the new watch's first delivery brings it.
    await lead.print(`tick\n${QUESTION}\n`)
    await lead.clock.advance(2000)
    await lead.clock.settle()

    const read = lead.prompts.join('\n')
    expect(read.split('lead watch went silent for').length - 1).toBe(1)
    expect(read).toContain(QUESTION)
    expect(lead.prompts.some((one) => one.split('\n').includes('tick'))).toBe(false)
  })

  test('asks the CLI for ticks, and never restarts a watch from a CLI that prints none, however quiet', async ($, on) => {
    const lead = await start($, on, { state: STATE, isStarted: true, draft: '' })
    expect(lead.envs[0]).toMatchObject({ ORCA_GAME_WATCH_TICKS: '1' })

    await lead.print(`${REPORT}\n`)
    await lead.clock.advance(150_000)
    await lead.clock.settle()

    expect(lead.prompts.join('\n')).not.toContain('went silent')
    expect(lead.prompts.join('\n')).toContain(REPORT)
  })

  test('hands a question printed while the lead is busy in a turn over once that turn ends', async ($, on) => {
    const lead = await start($, on, { state: STATE, isStarted: true, draft: '' })
    await $.turn.start({ text: 'Review #1920', turnId: 't1' })

    await lead.print(`${QUESTION}\n`)
    await lead.clock.advance(60_000)
    await lead.clock.settle()
    expect(lead.prompts).toEqual([])

    await $.turn.complete(TURN_END)
    await lead.clock.advance(2000)
    await lead.clock.settle()
    expect(lead.prompts).toHaveLength(1)
    expect(lead.prompts[0]).toContain(QUESTION)
  })
  // Why (ORCA-1762): a draft held every report from 21:09 to 02:11, and nothing showed it.
  test('shows lines held behind a draft on the band, then hands them over with an alert after 3 min', async ($, on) => {
    const lead = await start($, on, { state: STATE, isStarted: true, draft: 'merge #12 when' })

    await lead.print(`${REPORT}\n`)
    await wait(lead, 75_000)
    expect(lead.prompts).toEqual([])
    const band = await $.ui.mount(ABOVE_PROMPT)
    expect(
      await band.find({
        type: 'Text',
        text: /^Orca team: 1 watch line waiting 1:\d\d, held by text in the prompt box$/
      })
    ).toBeDefined()
    await band.unmount()

    await wait(lead, 120_000)
    expect(lead.prompts).toHaveLength(1)
    expect(lead.prompts[0]).toContain(
      'alert the orca-game mod held 1 watch line for 3 min behind text in the prompt box'
    )
    expect(lead.prompts[0]).toContain(REPORT)
    expect(lead.shown).toEqual(['Orca team: 1 report, 1 alert'])
  })

  test('hands lines over with an alert after 3 min when Claude Code never answers the read of the prompt box', async ($, on) => {
    const lead = await start($, on, {
      state: STATE,
      isStarted: true,
      draft: '',
      isReadHung: true
    })

    await lead.print(`${REPORT}\n`)
    await wait(lead, 60_000)
    expect(lead.prompts).toEqual([])

    await wait(lead, 150_000)
    expect(lead.prompts).toHaveLength(1)
    expect(lead.prompts[0]).toContain('because Claude Code did not answer it')
    expect(lead.prompts[0]).toContain(REPORT)
  })

  test('keeps handing lines over after Claude Code never answers one of its prompts', async ($, on) => {
    const lead = await start($, on, { state: STATE, isStarted: true, draft: '', hungSubmits: 1 })

    await lead.print(`${REPORT}\n`)
    await wait(lead, 45_000)
    expect(lead.shown).toEqual(['Orca team: 1 report'])

    await lead.print(`${QUESTION}\n`)
    await wait(lead, 15_000)
    expect(lead.prompts.filter((one) => one.includes(QUESTION))).toHaveLength(1)
    expect(lead.appended.filter((row) => row.includes(REPORT))).toHaveLength(1)
  })
})

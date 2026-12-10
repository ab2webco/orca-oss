// Runs under `claude plugin test`: the mod runs the lead's `game watch --lead` and hands its lines to the lead (ORCA-1338).
import { describe, expect, mock } from 'claude-code/testing'
import { test } from './test-budget'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'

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

type World = {
  state: Record<string, unknown>
  isStarted: boolean
  draft: string
  /** The lead watch ends at once, as a CLI without `--lead` does. */
  isWatchBroken?: boolean
}

const start = async ($: Engine, on: On, world: World) => {
  const clock = mock.clock(on)
  const prompts: string[] = []
  const spawned: string[][] = []
  const ran: string[] = []
  const lines: string[] = []
  let wake: (() => void) | null = null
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
  on('prompt.read', () => ({ value: { text: world.draft, cursor: world.draft.length } }))
  on('prompt.submit', ($s, e) => {
    prompts.push(e.text)
    return { text: e.text }
  })
  on('tool.call', ($s, e) => {
    ran.push(String(Reflect.get(e, 'command')))
    return { result: { stdout: '', stderr: '' }, text: '' } as never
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
    if (!e.argv.includes('--lead')) {
      // The fleet watch: quiet for the whole test.
      await new Promise<void>(() => undefined)
      return { value: { code: 0, signal: null } }
    }
    if (world.isWatchBroken === true) {
      yield { stream: 'stderr' as const, text: 'Unknown flag: --lead\n' }
      return { value: { code: 1, signal: null } }
    }
    for (;;) {
      const line = lines.shift()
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
  const leadWatches = () => spawned.filter((argv) => argv.includes('--lead'))
  return { clock, prompts, ran, print, leadWatches }
}

const TURN_END = { turnId: 't1', answer: 'Done.', reason: 'completed', isAborted: false } as never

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
    expect(lead.prompts[1]).toBe(REPORT)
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

  test('keeps a report across a stop when the state flaps, and hands it over once after the restart', async ($, on) => {
    const world: World = { state: STATE, isStarted: true, draft: '' }
    const lead = await start($, on, world)
    await $.turn.start({ text: 'Check the queue', turnId: 't1' })
    await lead.print(`${REPORT}\n`)

    world.state = { ...STATE, leadElsewhere: { handle: 'term_a' } }
    await lead.clock.advance(65_000)
    await lead.clock.settle()
    await $.turn.complete(TURN_END)
    await lead.clock.advance(5000)
    await lead.clock.settle()
    expect(lead.prompts).toEqual([])

    world.state = STATE
    await lead.clock.advance(65_000)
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
})

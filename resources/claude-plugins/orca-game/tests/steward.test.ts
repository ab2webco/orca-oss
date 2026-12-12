// Runs under `claude plugin test`: the Orca steward picks a member's main-loop model and effort (ORCA-1242).
import { describe, expect, mock } from 'claude-code/testing'
import { test } from './test-budget'
import type { Engine, Plugin } from 'claude-code/testing'
import type { On } from 'claude-code'

const STATE = {
  config: {},
  sources: {},
  warnings: [],
  worktree: { id: 'w1', path: '/w', branch: 'b', displayName: 'Herrero · ORCA-7 Fix it' },
  agents: [],
  review: null,
  workItem: null,
  role: 'member'
}
const PLAN = [
  {
    phase: 'map',
    model: 'claude-sonnet-5-5',
    effort: 'low',
    why: 'read first'
  },
  {
    phase: 'implement',
    model: 'claude-opus-5-5',
    effort: 'xhigh',
    why: 'risky path'
  }
]
const LAUNCHED = { model: 'claude-sonnet-5-5', effort: 'medium' } as const

type World = {
  env?: Record<string, string>
  plan?: unknown[] | null
  haiku?: unknown
  quota?: number
  stores?: unknown[]
  /** Set for a store that keeps what the steward writes, and the env each state poll ran with. */
  memory?: Record<string, unknown>
  polls?: (Record<string, string> | undefined)[]
  highRiskPaths?: string[]
  /** Set to record each `$.env.set` the mods make. */
  sets?: { name: string; value?: string }[]
  /** The session id; a /clear moves it. */
  session?: string
  /** The state poll's answer, when not STATE. */
  state?: unknown
  /** What `orca plane issue` answers; absent, every tracker read fails. */
  tracker?: { title: string; description: string }
  /** Set to record each prompt the steward sends Haiku. */
  asked?: string[]
  /** Set to record the argv of every process the mods run. */
  runs?: string[][]
}
type Seen = { model: string; effort: unknown; agentId?: string }

// Publishes TEST_ADVISOR and TEST_ROUTER at start, as Jev does (a fake plugin cannot close over values).
const JEV: Plugin = {
  name: 'orca-jev-mod-skills',
  register(on) {
    on('session.start', async ($, e, next) => {
      const raw = await $.env.get('TEST_ADVISOR')
      if (raw !== undefined && raw !== null && raw !== '') {
        await $.state.set({ plugin: 'orca-jev-mod-skills', key: 'advisor' }, JSON.parse(raw))
      }
      const router = await $.env.get('TEST_ROUTER')
      if (router !== undefined && router !== null && router !== '') {
        await $.state.set(
          { plugin: 'orca-jev-mod-skills', key: 'routerSticky' },
          JSON.parse(router)
        )
      }
      return next(e)
    })
  }
}
const WITH_JEV = { plugins: [JEV] }
const jevAdvisor = (extra: Record<string, unknown>): string =>
  JSON.stringify({
    version: 1,
    line: 'jev',
    model: 'Sonnet 5.5',
    effort: 'medium',
    subagents: [],
    ci: [],
    notices: [],
    ...extra
  })

// Jev's router state; `rewrite` is true only in active mode once it picked another model or effort.
const jevRouter = (rewrite: boolean): string =>
  JSON.stringify({
    model: 'claude-sonnet-5-5',
    effort: 'medium',
    rewrite,
    configuredModel: 'claude-sonnet-5-5',
    configuredEffort: 'medium'
  })

const answer = (stdout: unknown) => ({
  value: {
    exitCode: 0,
    stdout: JSON.stringify(stdout),
    stderr: '',
    isStdoutTruncated: false,
    isStderrTruncated: false
  }
})

const start = async ($: Engine, on: On, world: World, seen: Seen[]) => {
  const clock = mock.clock(on)
  const vars: Record<string, string | undefined> = {
    ORCA_GAME_CLI: '/opt/orca/bin/orca',
    ORCA_GAME_ROLE: 'member',
    ...world.env
  }
  on('env.get', (_$, e) => ({ value: vars[e.name] }))
  on('session.start', ($s, e) => ({ cwd: e.cwd }))
  on('session.cwd', () => ({ value: '/w' }))
  on('session.root', () => ({ value: '/w' }))
  on('session.id', () => ({ value: world.session ?? 's1' }))
  on('session.end', (_$, e) => ({ sessionId: e.sessionId }))
  on('env.set', (_$, e) => {
    vars[e.name] = e.value
    world.sets?.push({ name: e.name, ...(e.value === undefined ? {} : { value: e.value }) })
    return { value: {} }
  })
  on('store.get', (_$, e) => ({ value: world.memory?.[e.key] }))
  on('store.set', (_$, e) => {
    world.stores?.push(e.key === 'steward' ? e.value : undefined)
    if (world.memory) {
      world.memory[e.key] = e.value
    }
    return { value: undefined }
  })
  on('ui.toast', () => ({ value: undefined }))
  on('ui.status', () => ({ value: undefined }))
  on('ui.render', () => ({ type: 'Text', props: {}, children: [] }) as never)
  on('turn.complete', () => ({ text: 'ok' }))
  on('prompt.submit', (_$, e) => ({ text: e.text }))
  on(
    'session.usage',
    () =>
      ({
        value: {
          startedAt: 0,
          context: {},
          rateLimits: [{ kind: 'five_hour', percentUsed: world.quota ?? 10 }]
        }
      }) as never
  )
  on('tool.call', (_$, e) =>
    (Reflect.get(e, 'command') as string | undefined)?.includes('fail')
      ? ({ isError: true, result: 'Exit code 1', text: 'Exit code 1' } as never)
      : ({ result: {}, text: '' } as never)
  )
  on('model.complete', (_$, e) => {
    world.asked?.push(e.prompt)
    return { value: world.haiku ?? { isAnswered: false, reason: 'aborted', usage: {} } } as never
  })
  on('process.run', (_$, e) => {
    world.runs?.push([...e.argv])
    if (e.argv.includes('state')) {
      world.polls?.push(e.init?.env)
    }
    if (e.argv.includes('issue')) {
      const item = e.argv.includes('plane') ? world.tracker : undefined
      return item
        ? answer({ id: 'i', ok: true, result: { workItem: item } })
        : { value: { ...answer({}).value, exitCode: 1 } }
    }
    return e.argv.includes('plan')
      ? answer({
          id: 'p',
          ok: true,
          result: {
            ticket: 'ORCA-7',
            known: true,
            plan: world.plan ? { source: 'lead', kind: null, phases: world.plan } : null,
            ...(world.highRiskPaths ? { highRiskPaths: world.highRiskPaths } : {})
          }
        })
      : answer(world.state ?? STATE)
  })
  on('turn.step', async function* (_$, e) {
    yield* []
    seen.push({ model: e.model, effort: e.effort, ...(e.agentId ? { agentId: e.agentId } : {}) })
    return {
      turnId: e.turnId,
      index: e.index,
      answer: '',
      toolUses: [],
      stopReason: 'end_turn',
      usage: null
    }
  })
  await $.session.start({ surface: 'terminal', isInteractive: true, cwd: '/w' })
  await clock.settle()
  return clock
}

const step = async ($: Engine, index: number, over: Record<string, unknown> = {}) => {
  const stream = $.turn.step({
    turnId: 't1',
    index,
    messageCount: 1,
    ...LAUNCHED,
    ...over
  } as never)
  for await (const _chunk of stream) {
    // drain
  }
  await stream.result
}

const edit = ($: Engine) =>
  $.tool.call({ tool: 'Edit', file_path: '/w/src/a.ts', old_string: 'a', new_string: 'b' } as never)

describe('the Orca steward', () => {
  test("follows the lead's plan, and an edit raises the member to Opus from the next step", async ($, on) => {
    const seen: Seen[] = []
    const clock = await start($, on, { plan: PLAN }, seen)
    await step($, 0)
    await clock.settle()
    await step($, 1)
    await edit($)
    await clock.settle()
    await step($, 2)
    expect(seen.map((one) => `${one.model}/${String(one.effort)}`)).toEqual([
      'claude-sonnet-5-5/medium',
      'claude-sonnet-5-5/low',
      'claude-opus-5-5/xhigh'
    ])
  })

  test("moves only this session's steps: it runs nothing that saves the account's model or effort", async ($, on) => {
    // Why (ORCA-1719): a typed /model or /effort saves the pick to the account's settings.json.
    const seen: Seen[] = []
    const runs: string[][] = []
    const clock = await start($, on, { plan: PLAN, runs }, seen)
    await step($, 0)
    await clock.settle()
    await step($, 1)
    await edit($)
    await clock.settle()
    await step($, 2)
    expect(seen.at(-1)?.model).toBe('claude-opus-5-5')
    expect(runs.length).toBeGreaterThan(0)
    const saves = runs.filter((argv) =>
      /\/(?:model|effort)\b|settings\.json|\bconfig\s+set\b|terminal\s+send/.test(argv.join(' '))
    )
    expect(saves).toEqual([])
  })

  test('acts when Jev is installed but its router rewrites nothing', WITH_JEV, async ($, on) => {
    const seen: Seen[] = []
    // Why routedModel too: Jev reports it in measure mode as well, where it changes nothing.
    const env = {
      TEST_ADVISOR: jevAdvisor({ routedModel: 'claude-sonnet-5-5' }),
      TEST_ROUTER: jevRouter(false)
    }
    const clock = await start($, on, { plan: PLAN, env }, seen)
    await step($, 0)
    await edit($)
    await clock.settle()
    await step($, 1)
    expect(seen.at(-1)?.model).toBe('claude-opus-5-5')
  })

  test("stands down while Jev's router rewrites this member's steps", WITH_JEV, async ($, on) => {
    const seen: Seen[] = []
    const env = { TEST_ADVISOR: jevAdvisor({}), TEST_ROUTER: jevRouter(true) }
    const stores: unknown[] = []
    const clock = await start($, on, { plan: PLAN, env, stores }, seen)
    await step($, 0)
    await edit($)
    await clock.settle()
    await step($, 1)
    expect(seen.at(-1)).toEqual({ model: 'claude-sonnet-5-5', effort: 'medium' })
    // Why: the log must not claim a raise Jev's router overrode.
    const record = Reflect.get(stores.findLast(Boolean) as object, 's1') as {
      standDown: unknown
      decisions: { moment: string; applied: boolean }[]
    }
    expect(record.standDown).toBe('router')
    expect(record.decisions.find((one) => one.moment === 'edit')?.applied).toBe(false)
  })

  test('stands down on a step that already names another model', async ($, on) => {
    const seen: Seen[] = []
    const clock = await start($, on, { plan: PLAN }, seen)
    await step($, 0)
    await edit($)
    await clock.settle()
    await step($, 1, { model: 'claude-fable-5-2' })
    expect(seen.at(-1)?.model).toBe('claude-fable-5-2')
  })

  test('keeps a model Orca pinned at launch and still moves the effort', async ($, on) => {
    const seen: Seen[] = []
    const clock = await start($, on, { plan: PLAN, env: { ORCA_AGENT_MODEL_PINNED: '1' } }, seen)
    await step($, 0)
    await edit($)
    await clock.settle()
    await step($, 1)
    expect(seen.at(-1)).toEqual({ model: 'claude-sonnet-5-5', effort: 'xhigh' })
  })

  test('never touches a subagent step or a pane that is not a member', async ($, on) => {
    const seen: Seen[] = []
    const clock = await start($, on, { plan: PLAN }, seen)
    await step($, 0)
    await edit($)
    await clock.settle()
    await step($, 1, { agentId: 'sub-1' })
    expect(seen.at(-1)).toEqual({ ...LAUNCHED, agentId: 'sub-1' })
  })

  test('a pane that never ran the lead rules is never steered', async ($, on) => {
    const seen: Seen[] = []
    const world = { plan: PLAN, env: { ORCA_GAME_ROLE: '' }, memory: {} }
    const clock = await start($, on, world, seen)
    await $.prompt.submit({ text: 'hi', wait: false, origin: { kind: 'composer' } })
    await step($, 0)
    await edit($)
    await clock.settle()
    await step($, 1)
    expect(seen.map((one) => one.effort)).toEqual(['medium', 'medium'])
  })

  test("without a plan Haiku judges after the member's first tools, from the tracker's ticket", async ($, on) => {
    const seen: Seen[] = []
    const asked: string[] = []
    const haiku = {
      isAnswered: true,
      text: '{"kind":"read","confidence":0.9,"why":"audit only"}',
      usage: { input_tokens: 900, output_tokens: 20 }
    }
    const tracker = { title: 'Fix the sidebar restore', description: 'It forgets its width.' }
    const clock = await start($, on, { plan: null, haiku, tracker, asked }, seen)
    const opus = { model: 'claude-opus-5-5', effort: 'high' }
    await step($, 0, opus)
    await clock.settle()
    // Why (ORCA-1602): at session start Haiku had only the ticket id and never passed 0.7.
    expect(asked).toEqual([])
    for (const file of ['a', 'b', 'c']) {
      await $.tool.call({ tool: 'Read', file_path: `/w/src/${file}.ts` } as never)
    }
    await clock.settle()
    await step($, 1, opus)
    expect(asked).toHaveLength(1)
    expect(asked[0]).toContain(
      'Ticket: ORCA-7\nTitle: Fix the sidebar restore\nDescription:\nIt forgets its width.'
    )
    expect(asked[0]).toContain('Last tools:\nRead /w/src/a.ts\nRead /w/src/b.ts\nRead /w/src/c.ts')
    // Why Opus stays (ORCA-1350): an unread cache counts as warm, so only the effort moves.
    expect(seen.at(-1)).toEqual({ model: 'claude-opus-5-5', effort: 'medium' })
  })

  test("a poll that reads only the worktree's name is judged on the brief's ticket and title", async ($, on) => {
    const asked: string[] = []
    const state = { ...STATE, worktree: { ...STATE.worktree, displayName: 'orca-9' } }
    const brief = '=== TASK ===\nWork on ORCA-9: Brief title wins\nhttps://t/ORCA-9'
    const clock = await start($, on, { plan: null, state, asked }, [])
    await $.prompt.submit({ text: brief, wait: false, origin: { kind: 'composer' } })
    await step($, 0)
    for (const file of ['a', 'b', 'c']) {
      await $.tool.call({ tool: 'Read', file_path: `/w/${file}.ts` } as never)
    }
    await clock.settle()
    expect(asked[0]).toContain('Ticket: ORCA-9\nTitle: Brief title wins\n</ticket>')
  })

  test('Haiku slow or failing keeps the current model, silently', async ($, on) => {
    const seen: Seen[] = []
    const asked: string[] = []
    const clock = await start($, on, { plan: null, asked }, seen)
    await step($, 0)
    for (const file of ['a', 'b', 'c']) {
      await $.tool.call({ tool: 'Read', file_path: `/w/${file}.ts` } as never)
    }
    await clock.settle()
    await step($, 1)
    expect(asked).toHaveLength(1)
    expect(seen.at(-1)).toEqual(LAUNCHED)
  })

  test('the same test failing twice raises the effort to test-fix on Opus', async ($, on) => {
    const seen: Seen[] = []
    const clock = await start($, on, { plan: PLAN }, seen)
    await step($, 0)
    await clock.settle()
    for (let i = 0; i < 2; i += 1) {
      await $.tool.call({ tool: 'Bash', command: 'pnpm vitest run fail.test.ts' } as never)
    }
    await clock.settle()
    await step($, 1)
    expect(seen.at(-1)).toEqual({ model: 'claude-opus-5-5', effort: 'high' })
  })

  test('a review that never edits stays on Opus: its plan starts in design', async ($, on) => {
    const seen: Seen[] = []
    const review = [
      { phase: 'map', model: 'claude-sonnet-5-5', effort: 'medium', why: 'read the diff' },
      { phase: 'design', model: 'claude-opus-5-5', effort: 'high', why: 'judge it' }
    ]
    const opus = { model: 'claude-opus-5-5', effort: 'high' }
    const clock = await start($, on, { plan: review }, seen)
    await step($, 0, opus)
    await clock.settle()
    await $.tool.call({ tool: 'Read', file_path: '/w/src/a.ts' } as never)
    await step($, 1, opus)
    expect(seen.at(-1)).toEqual(opus)
  })

  test('past 85 % of a usage window the effort drops one level, the model stays', async ($, on) => {
    const seen: Seen[] = []
    const clock = await start($, on, { plan: PLAN, quota: 90 }, seen)
    await step($, 0)
    await edit($)
    await clock.settle()
    await step($, 1)
    expect(seen.at(-1)).toEqual({ model: 'claude-opus-5-5', effort: 'xhigh' })
    await $.turn.complete({
      reason: 'answer',
      answer: 'ok',
      durationMs: 1,
      isAborted: false,
      turnId: 't1'
    } as never)
    await clock.settle()
    await step($, 2)
    expect(seen.at(-1)).toEqual({ model: 'claude-opus-5-5', effort: 'high' })
  })

  test('a push after editing lowers the effort, never the model the next edit runs on', async ($, on) => {
    const seen: Seen[] = []
    const clock = await start($, on, { plan: PLAN }, seen)
    await step($, 0)
    await edit($)
    await $.tool.call({ tool: 'Bash', command: 'git push -u origin x' } as never)
    await clock.settle()
    await step($, 1)
    expect(seen.at(-1)).toEqual({ model: 'claude-opus-5-5', effort: 'low' })
  })
})

describe("the steward's report to Orca (ORCA-1242)", () => {
  test('rides the state poll with its pick, plan, ticket and the edit decision', async ($, on) => {
    const seen: Seen[] = []
    const world: World = { plan: PLAN, memory: {}, polls: [] }
    const clock = await start($, on, world, seen)
    await step($, 0)
    await clock.settle()
    await step($, 1)
    await edit($)
    await clock.settle()
    await $.turn.complete({
      reason: 'answer',
      answer: 'ok',
      durationMs: 1,
      isAborted: false,
      turnId: 't1'
    })
    await clock.settle()
    const raw = world.polls?.findLast((env) => env?.ORCA_GAME_STEWARD)?.ORCA_GAME_STEWARD
    const report = JSON.parse(raw ?? 'null') as Record<string, unknown> & {
      decisions: { moment: string; applied: boolean }[]
    }
    expect(report).toMatchObject({
      version: 1,
      session: 's1',
      ticket: 'ORCA-7',
      model: 'claude-opus-5-5',
      effort: 'xhigh',
      phase: 'implement',
      plan: 'plan',
      standDown: null,
      pinned: { model: false, effort: false }
    })
    expect(report.decisions.map((one) => `${one.moment}:${String(one.applied)}`)).toEqual([
      'plan:true',
      'edit:true'
    ])
  })

  // Why: a claude started inside the pane inherits ORCA_GAME_ROLE=member and the mark (ORCA-1351).
  test("a claude started inside a member's pane is never steered and keeps no record", async ($, on) => {
    const seen: Seen[] = []
    const env = { ORCA_GAME_PANE_SESSION: 'member-session' }
    const world: World = { plan: PLAN, env, memory: {}, stores: [], polls: [] }
    const clock = await start($, on, world, seen)
    await step($, 0)
    await edit($)
    await clock.settle()
    await step($, 1)
    expect(seen.map((one) => one.model)).toEqual(['claude-sonnet-5-5', 'claude-sonnet-5-5'])
    expect(world.stores?.some(Boolean)).toBe(false)
    expect(world.polls?.some((one) => one?.ORCA_GAME_STEWARD)).toBe(false)
  })

  test("the member's own session marks the pane for the claudes it starts", async ($, on) => {
    const world: World = { plan: PLAN, sets: [] }
    await start($, on, world, [])
    await step($, 0)
    expect(world.sets).toContainEqual({ name: 'ORCA_GAME_PANE_SESSION', value: 's1' })
  })

  test("a /clear moves the member's mark to its new id, so a reload after it still steers", async ($, on) => {
    const seen: Seen[] = []
    const world: World = { plan: PLAN, sets: [] }
    const clock = await start($, on, world, seen)
    await step($, 0)
    world.session = 's2'
    await $.session.end({ reason: 'clear', sessionId: 's1', resume: { id: 's1' } } as never)
    await step($, 1)
    await edit($)
    await clock.settle()
    await step($, 2)
    expect(world.sets).toEqual([
      { name: 'ORCA_GAME_PANE_SESSION', value: 's1' },
      { name: 'ORCA_GAME_PANE_SESSION' },
      { name: 'ORCA_GAME_PANE_SESSION', value: 's2' }
    ])
    expect(seen.at(-1)?.model).toBe('claude-opus-5-5')
  })

  test('a pane its own session already marked, as after a reload, is still steered', async ($, on) => {
    const seen: Seen[] = []
    const clock = await start($, on, { plan: PLAN, env: { ORCA_GAME_PANE_SESSION: 's1' } }, seen)
    await step($, 0)
    await edit($)
    await clock.settle()
    await step($, 1)
    expect(seen.at(-1)?.model).toBe('claude-opus-5-5')
  })

  test('a lead pane sends no steward report', async ($, on) => {
    const world: World = { env: { ORCA_GAME_ROLE: 'lead' }, memory: {}, polls: [] }
    const clock = await start($, on, world, [])
    await step($, 0)
    await clock.settle()
    expect(world.polls?.length).toBeGreaterThan(0)
    expect(world.polls?.some((env) => env?.ORCA_GAME_STEWARD)).toBe(false)
  })
})

describe('the key moments PR 3c adds (ORCA-1242)', () => {
  const HIGH = PLAN.map((one) => (one.phase === 'implement' ? { ...one, effort: 'high' } : one))
  const editAt = ($: Engine, path: string) =>
    $.tool.call({ tool: 'Edit', file_path: path, old_string: 'a', new_string: 'b' } as never)
  const picks = (seen: Seen[]) => seen.map((one) => `${one.model}/${String(one.effort)}`)

  test("an approved plan moves the member to the lead's implement phase before any edit", async ($, on) => {
    const seen: Seen[] = []
    const clock = await start($, on, { plan: PLAN }, seen)
    await step($, 0)
    await clock.settle()
    await step($, 1)
    await $.tool.call({ tool: 'ExitPlanMode', plan: 'do it' } as never)
    await clock.settle()
    await step($, 2)
    expect(picks(seen)).toEqual([
      'claude-sonnet-5-5/medium',
      'claude-sonnet-5-5/low',
      'claude-opus-5-5/xhigh'
    ])
  })

  test("the first edit of an orca.yaml high-risk path runs at xhigh over the plan's high", async ($, on) => {
    const seen: Seen[] = []
    const world = { plan: HIGH, highRiskPaths: ['src/main/runtime/'] }
    const clock = await start($, on, world, seen)
    await step($, 0)
    await clock.settle()
    await editAt($, '/w/src/a.ts')
    await clock.settle()
    await step($, 1)
    await editAt($, '/w/src/main/runtime/b.ts')
    await clock.settle()
    await step($, 2)
    expect(picks(seen).slice(1)).toEqual(['claude-opus-5-5/high', 'claude-opus-5-5/xhigh'])
  })
})

describe('the steward in the lead pane (ORCA-1606)', () => {
  const OPUS = { model: 'claude-opus-5-5', effort: 'medium' }
  const leadWorld = (): World => ({
    env: { ORCA_GAME_ROLE: '' },
    memory: { 'lead-started-sessions': ['s1'] },
    stores: []
  })
  const picks = (seen: Seen[]) => seen.map((one) => `${one.model}/${String(one.effort)}`)

  test('the person asks: the same turn decides at high; a Monitor watches at low', async ($, on) => {
    const seen: Seen[] = []
    const clock = await start($, on, leadWorld(), seen)
    await $.prompt.submit({ text: 'merge it', wait: false, origin: { kind: 'composer' } })
    await step($, 0, OPUS)
    await $.tool.call({ tool: 'Monitor', command: 'orca game watch --lead' } as never)
    await clock.settle()
    await step($, 1, OPUS)
    await $.tool.call({ tool: 'Bash', command: 'gh pr diff 1740' } as never)
    await clock.settle()
    await step($, 2, OPUS)
    expect(picks(seen)).toEqual([
      'claude-opus-5-5/high',
      'claude-opus-5-5/low',
      'claude-opus-5-5/high'
    ])
  })

  test('a watch line watches, and a lead on Sonnet reviews on the Opus floor', async ($, on) => {
    const seen: Seen[] = []
    const world = leadWorld()
    const clock = await start($, on, world, seen)
    await $.prompt.submit({ text: 'report', wait: false, origin: { kind: 'plugin' } as never })
    await step($, 0)
    await $.tool.call({ tool: 'Read', file_path: '/w/.orca/reports/a.md' } as never)
    await clock.settle()
    await step($, 1)
    expect(picks(seen)).toEqual(['claude-sonnet-5-5/low', 'claude-opus-5-5/high'])
    const record = Reflect.get(world.stores?.findLast(Boolean) as object, 's1') as {
      ticket: unknown
      decisions: { moment: string; phase: string }[]
    }
    expect(record.ticket).toBeNull()
    expect(record.decisions.map((one) => `${one.moment}:${one.phase}`)).toEqual([
      'lead-watch:watching',
      'lead-review:reviewing'
    ])
  })

  test(
    "stands down in the lead too while Jev's router rewrites its steps",
    WITH_JEV,
    async ($, on) => {
      const seen: Seen[] = []
      const world = { ...leadWorld(), env: { ORCA_GAME_ROLE: '', TEST_ROUTER: jevRouter(true) } }
      const clock = await start($, on, world, seen)
      await $.prompt.submit({ text: 'go', wait: false, origin: { kind: 'composer' } })
      await step($, 0, OPUS)
      await clock.settle()
      expect(seen.at(-1)).toEqual(OPUS)
    }
  )

  test('a move that keeps model and effort is not recorded: reviewing after deciding stays high', async ($, on) => {
    const world = leadWorld()
    const clock = await start($, on, world, [])
    await $.prompt.submit({ text: 'look at #12', wait: false, origin: { kind: 'composer' } })
    await step($, 0, OPUS)
    await $.tool.call({ tool: 'Bash', command: 'gh pr diff 12' } as never)
    await clock.settle()
    await step($, 1, OPUS)
    const record = Reflect.get(world.stores?.findLast(Boolean) as object, 's1') as {
      phase: string
      decisions: { moment: string; from: { effort: string }; to: { effort: string } }[]
    }
    expect(record.phase).toBe('reviewing')
    expect(
      record.decisions.map((one) => `${one.moment}:${one.from.effort}>${one.to.effort}`)
    ).toEqual(['person:medium>high'])
  })
})

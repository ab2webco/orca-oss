// Runs under `claude plugin test`: the context steward compacts a member at a task boundary (ORCA-1714).
import { describe, expect, mock } from 'claude-code/testing'
import { test } from './test-budget'
import type { Engine } from 'claude-code/testing'
import type { On } from 'claude-code'

const TURN = {
  reason: 'answer',
  answer: 'ok',
  durationMs: 1,
  isAborted: false,
  turnId: 't1'
} as const
const WORKER_DONE =
  'orca orchestration send --from term_1 --type worker_done --subject done --task-id task_1'
const STATE = {
  config: {},
  sources: {},
  warnings: [],
  worktree: {
    id: 'w1',
    path: '/w',
    branch: 'b',
    displayName: 'Herrero · ORCA-7 Fix it'
  },
  agents: [],
  review: null,
  workItem: null,
  role: 'member'
}

type World = {
  role?: string
  /** The context the session reports, by call: the last value repeats. */
  tokens: number[]
  window?: number
  /** What each compaction was asked to keep; the kit leaves the engine's own fields out. */
  compacts: { instructions?: string }[]
  statuses: (string | undefined)[]
  memory: Record<string, unknown>
  /** Set to refuse every compaction, as a headless session's engine does. */
  refuse?: string
}

const worldOf = (tokens: number[], role = 'member'): World => ({
  role,
  tokens,
  compacts: [],
  statuses: [],
  memory: {}
})

const start = async ($: Engine, on: On, world: World) => {
  const clock = mock.clock(on)
  const vars: Record<string, string | undefined> = {
    ORCA_GAME_CLI: '/opt/orca/bin/orca',
    ORCA_GAME_ROLE: world.role
  }
  let usageCalls = 0
  on('env.get', (_$, e) => ({ value: vars[e.name] }))
  on('env.set', (_$, e) => {
    vars[e.name] = e.value
    return { value: {} }
  })
  on('session.start', (_$, e) => ({ cwd: e.cwd }))
  on('session.cwd', () => ({ value: '/w' }))
  on('session.root', () => ({ value: '/w' }))
  on('session.id', () => ({ value: 's1' }))
  on('store.get', (_$, e) => ({ value: world.memory[e.key] }))
  on('store.set', (_$, e) => {
    world.memory[e.key] = e.value
    return { value: undefined }
  })
  on('ui.toast', () => ({ value: undefined }))
  on('ui.status', (_$, e) => {
    world.statuses.push(Reflect.get(e, 'text') as string | undefined)
    return { value: undefined }
  })
  on('ui.render', () => ({ type: 'Text', props: {}, children: [] }) as never)
  on('turn.complete', () => ({ text: 'ok' }))
  on('session.usage', () => {
    const tokens = world.tokens[Math.min(usageCalls, world.tokens.length - 1)]
    usageCalls += 1
    return {
      value: {
        startedAt: 0,
        context: { tokens, window: world.window ?? 1_000_000 },
        rateLimits: []
      }
    } as never
  })
  on('session.compact', (_$, e) => {
    world.compacts.push(e.instructions ? { instructions: e.instructions } : {})
    if (world.refuse !== undefined) {
      return { skip: world.refuse }
    }
    return {
      messages: [{ role: 'user', text: 'summary', toolUses: [] }],
      tokensBefore: 200_000,
      tokensAfter: 14_000
    } as never
  })
  on('tool.call', () => ({ result: {}, text: '' }) as never)
  on('process.run', () => ({
    value: {
      exitCode: 0,
      stdout: JSON.stringify(STATE),
      stderr: '',
      isStdoutTruncated: false,
      isStderrTruncated: false
    }
  }))
  await $.session.start({
    surface: 'terminal',
    isInteractive: true,
    cwd: '/w'
  })
  await clock.settle()
  return clock
}

const bash = ($: Engine, command: string, agentId?: string) =>
  $.tool.call({
    tool: 'Bash',
    command,
    ...(agentId ? { agentId } : {})
  } as never)

const turnEnd = async (
  $: Engine,
  clock: { advance: (ms: number) => Promise<void> },
  extra = {}
) => {
  await $.turn.complete({ ...TURN, ...extra } as never)
  await clock.advance(2000)
}

const MEASURE = { options: { contextSteward: 'measure' } }
const ACTIVE = {
  options: { contextSteward: 'active', contextThresholdK: 120 }
}

describe('the context steward', () => {
  test('by default compacts a member whose turn closed its task past 120k', async ($, on) => {
    const world = worldOf([200_000])
    const clock = await start($, on, world)
    await bash($, WORKER_DONE)
    await turnEnd($, clock)
    expect(world.compacts).toHaveLength(1)
    // Why: the member must still be able to report after the summary replaces its brief.
    expect(world.compacts[0]?.instructions).toContain('orca orchestration')
    expect(world.statuses.at(-1)).toBe('context 200k → 14k (task closed)')
    const log = world.memory.contextSteward as {
      outcome: string
      boundary: string
    }[]
    expect(log.at(-1)).toMatchObject({
      outcome: 'compacted',
      boundary: 'worker-done',
      after: 14_000
    })
  })

  test('never compacts mid-task below the hard limit', ACTIVE, async ($, on) => {
    const world = worldOf([500_000])
    const clock = await start($, on, world)
    await bash($, 'npm test')
    await turnEnd($, clock)
    expect(world.compacts).toEqual([])
  })

  test('compacts at any turn end past 80% of the window', ACTIVE, async ($, on) => {
    const world = worldOf([820_000])
    const clock = await start($, on, world)
    await turnEnd($, clock)
    expect(world.compacts).toHaveLength(1)
    expect(world.statuses.at(-1)).toBe('context 200k → 14k (context past 80%)')
  })

  test('leaves a closed task below the threshold alone', ACTIVE, async ($, on) => {
    const world = worldOf([90_000])
    const clock = await start($, on, world)
    await bash($, 'gh pr create --fill')
    await turnEnd($, clock)
    expect(world.compacts).toEqual([])
  })

  test('steps back when another steward compacted first', ACTIVE, async ($, on) => {
    // Why: Jev's steward at the same boundary lands first; the re-read sees the smaller context.
    const world = worldOf([200_000, 15_000])
    const clock = await start($, on, world)
    await bash($, WORKER_DONE)
    await turnEnd($, clock)
    expect(world.compacts).toEqual([])
  })

  test('in measure mode only logs and says what it would do', MEASURE, async ($, on) => {
    const world = worldOf([200_000])
    const clock = await start($, on, world)
    await bash($, WORKER_DONE)
    await turnEnd($, clock)
    expect(world.compacts).toEqual([])
    expect(world.statuses.at(-1)).toBe('context 200k (task closed; measure mode: would compact)')
    const log = world.memory.contextSteward as {
      outcome: string
      mode: string
    }[]
    expect(log).toHaveLength(1)
    expect(log[0]).toMatchObject({ mode: 'measure', outcome: 'measured' })
    // The boundary is spent: the next turn end without a new one logs nothing more.
    await turnEnd($, clock)
    expect(world.memory.contextSteward).toHaveLength(1)
  })

  test("ignores a subagent's report and a subagent's turn end", ACTIVE, async ($, on) => {
    const world = worldOf([200_000])
    const clock = await start($, on, world)
    await bash($, WORKER_DONE, 'agent-1')
    await turnEnd($, clock)
    await bash($, WORKER_DONE)
    await turnEnd($, clock, { agentId: 'agent-1' })
    expect(world.compacts).toEqual([])
  })

  test('never compacts the lead or a plain session', ACTIVE, async ($, on) => {
    const world = worldOf([900_000], 'lead')
    const clock = await start($, on, world)
    await bash($, WORKER_DONE)
    await turnEnd($, clock)
    expect(world.compacts).toEqual([])
  })

  test(
    'says why a compaction did not run, and does not retry it every turn',
    ACTIVE,
    async ($, on) => {
      const world = { ...worldOf([850_000]), refuse: 'headless' }
      const clock = await start($, on, world)
      await turnEnd($, clock)
      await turnEnd($, clock)
      expect(world.compacts).toHaveLength(1)
      expect(world.statuses.at(-1)).toBe(
        'context 850k (context past 80%; compaction did not run: headless)'
      )
      const log = world.memory.contextSteward as { outcome: string; reason: string }[]
      expect(log).toEqual([expect.objectContaining({ outcome: 'failed', reason: 'headless' })])
    }
  )

  test(
    'does nothing when the account turned it off',
    { options: { contextSteward: 'off' } },
    async ($, on) => {
      const world = worldOf([900_000])
      const clock = await start($, on, world)
      await bash($, WORKER_DONE)
      await turnEnd($, clock)
      expect(world.compacts).toEqual([])
      expect(world.memory.contextSteward).toBeUndefined()
    }
  )
})

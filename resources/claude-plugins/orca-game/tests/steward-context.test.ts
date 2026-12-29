// Runs under `claude plugin test`: Haiku decides when a member compacts, the ceiling backs it (ORCA-1768).
import { describe, expect } from 'claude-code/testing'
import type { On } from 'claude-code'
import { test } from './test-budget'
import {
  bash,
  start,
  submit,
  turnEnd,
  verdict,
  wait,
  WORKER_DONE,
  worldOf,
  type World
} from './steward-context-world'

const MEASURE = { options: { contextSteward: 'measure' } }
const ACTIVE = { options: { contextSteward: 'active' } }
const NO_JUDGE = { options: { contextSteward: 'active', contextJudge: 'off' } }
const MINUTE = 60_000
type Row = {
  why: string
  source: string
  decision?: string
  outcome: string
  boundary: string | null
  said?: string
  keep?: string
  cache?: { warm: boolean; ttl: string }
  after?: number
  reason?: string
}
const rows = (world: World) => (world.memory.contextSteward ?? []) as Row[]
type AfterHook = (s: unknown, e: { ms: number }, next: unknown) => unknown
/** Records the delay of every `$.clock.after` the mod arms, so a test reads it without waiting it out. */
const recordingAfters = (on: On, afters: number[]): On => {
  const register = on as unknown as (event: string, ...rest: unknown[]) => unknown
  return ((event: string, ...rest: unknown[]) => {
    const hook = rest.at(-1) as AfterHook
    return event === 'clock.after'
      ? register(event, ...rest.slice(0, -1), ((s, e, next) => {
          afters.push(e.ms)
          return hook(s, e, next)
        }) satisfies AfterHook)
      : register(event, ...rest)
  }) as unknown as On
}
const withHaiku = (tokens: number[], ...replies: (string | null)[]): World => ({
  ...worldOf(tokens),
  haiku: replies
})

describe('the context steward asks Haiku at a task boundary', () => {
  test('compacts when Haiku says so, with its focus in the summary', async ($, on) => {
    const world = withHaiku([200_000], verdict('compact', 'PR open, task done', 'PR #12 and CI'))
    const clock = await start($, on, world)
    await bash($, WORKER_DONE)
    await turnEnd($, clock)
    expect(world.asked).toHaveLength(1)
    expect(world.asked[0]).toContain(
      'a task just closed and no new task has started yet (worker-done)'
    )
    expect(world.asked[0]).toContain('Prompt cache: warm, 1h TTL')
    expect(world.asked[0]).toContain('Compact now: $')
    expect(world.compacts).toHaveLength(1)
    // Why: the member must still be able to report after the summary replaces its brief.
    expect(world.compacts[0]?.instructions).toContain('orca orchestration')
    expect(world.compacts[0]?.instructions).toContain('Focus: PR #12 and CI')
    expect(world.statuses.at(-1)).toBe('context 200k → 14k (task closed: PR open, task done)')
    expect(rows(world).at(-1)).toMatchObject({
      why: 'task-boundary',
      boundary: 'worker-done',
      source: 'haiku',
      decision: 'compact',
      outcome: 'compacted',
      cache: { warm: true, ttl: '1h' },
      after: 14_000
    })
  })

  test('waits when Haiku says the member still needs what it read', ACTIVE, async ($, on) => {
    const world = withHaiku([200_000], verdict('wait', 'still fixing the failing test'))
    const clock = await start($, on, world)
    await bash($, 'gh pr create --fill')
    await turnEnd($, clock)
    expect(world.compacts).toEqual([])
    expect(world.statuses.at(-1)).toBe(
      'context 200k (task closed; Haiku: wait: still fixing the failing test; ceiling 250k)'
    )
    expect(rows(world).at(-1)).toMatchObject({
      decision: 'wait',
      outcome: 'waited',
      said: 'still fixing the failing test'
    })
  })

  test('never asks below the floor, where a summary cannot pay', ACTIVE, async ($, on) => {
    const world = withHaiku([50_000], verdict('compact'))
    const clock = await start($, on, world)
    await bash($, WORKER_DONE)
    await turnEnd($, clock)
    expect(world.asked).toEqual([])
    expect(world.compacts).toEqual([])
  })

  test('asks nothing and compacts nothing mid-task under the ceiling', ACTIVE, async ($, on) => {
    const world = withHaiku([240_000], verdict('compact'))
    const clock = await start($, on, world)
    await bash($, 'npm test')
    await turnEnd($, clock)
    expect(world.asked).toEqual([])
    expect(world.compacts).toEqual([])
  })

  test('keeps the conversation when Haiku gives no verdict', ACTIVE, async ($, on) => {
    const world = withHaiku([200_000], null)
    const clock = await start($, on, world)
    await bash($, WORKER_DONE)
    await turnEnd($, clock)
    expect(world.compacts).toEqual([])
    expect(world.statuses.at(-1)).toBe(
      'context 200k (task closed; Haiku: wait: no verdict (api-error); ceiling 250k)'
    )
    expect(rows(world).at(-1)).toMatchObject({ outcome: 'unjudged', reason: 'api-error' })
  })

  test('keeps the conversation when Haiku answers no decision', ACTIVE, async ($, on) => {
    const world = withHaiku([200_000], '{"decision": "maybe"}')
    const clock = await start($, on, world)
    await bash($, WORKER_DONE)
    await turnEnd($, clock)
    expect(world.compacts).toEqual([])
    expect(rows(world).at(-1)).toMatchObject({ outcome: 'unjudged', reason: 'unreadable' })
  })

  test('in measure mode asks Haiku and logs what it would do', MEASURE, async ($, on) => {
    const world = withHaiku([200_000], verdict('compact'))
    const clock = await start($, on, world)
    await bash($, WORKER_DONE)
    await turnEnd($, clock)
    expect(world.compacts).toEqual([])
    expect(world.statuses.at(-1)).toBe(
      'context 200k (task closed: the task is done; measure mode: would compact)'
    )
    expect(rows(world)).toEqual([expect.objectContaining({ mode: 'measure', outcome: 'measured' })])
    // The boundary is spent: the next turn end without a new one asks nothing more.
    await turnEnd($, clock)
    expect(world.asked).toHaveLength(1)
  })
})

describe('the context steward on a cold cache', () => {
  test(
    'asks before the next turn once the cache lapsed, and compacts first',
    ACTIVE,
    async ($, on) => {
      const world = {
        ...withHaiku([200_000], verdict('compact', 'cache cold, prefix paid anyway')),
        ttl: '5m' as const
      }
      const clock = await start($, on, world)
      await turnEnd($, clock)
      expect(world.asked).toEqual([])
      await wait(clock, 5 * MINUTE)
      // Why held: the engine refuses a compaction under the turn a prompt hook holds.
      expect(await submit($, 'fix the test')).toEqual({
        drop: 'compacting first: the prompt cache is cold'
      })
      expect(world.asked).toHaveLength(1)
      expect(world.asked[0]).toContain('a new turn is about to start on a cold prompt cache')
      expect(world.asked[0]).toContain('Prompt cache: cold, 5m TTL')
      await clock.advance(100)
      expect(world.compacts).toHaveLength(1)
      expect(world.submitted).toEqual(['fix the test'])
      expect(rows(world).at(-1)).toMatchObject({
        why: 'cold-cache',
        decision: 'compact',
        outcome: 'compacted',
        cache: { warm: false, ttl: '5m' }
      })
    }
  )

  test('never asks on a warm cache before a turn', ACTIVE, async ($, on) => {
    const world = withHaiku([200_000], verdict('compact'))
    const clock = await start($, on, world)
    await turnEnd($, clock)
    // Why 10 minutes: past a 5m TTL, so only the 1h default keeps the cache warm here.
    await wait(clock, 10 * MINUTE)
    expect(await submit($, 'next')).toEqual({ text: 'next' })
    expect(world.asked).toEqual([])
    expect(world.compacts).toEqual([])
  })

  test(
    'asks once the session sat idle past the TTL, and not again on the next prompt',
    ACTIVE,
    async ($, on) => {
      // Why 5m: the idle timer is one hook with 10 s of real time, and an hour of 120 ms scene
      // ticks took 11.6 s on the Windows queue runner (ORCA-1832).
      const world = {
        ...withHaiku([200_000], verdict('wait', 'the member waits on CI')),
        ttl: '5m' as const
      }
      const clock = await start($, on, world)
      await turnEnd($, clock)
      await wait(clock, 6 * MINUTE)
      expect(world.asked).toHaveLength(1)
      expect(world.asked[0]).toContain('sat idle until its prompt cache lapsed')
      expect(rows(world).at(-1)).toMatchObject({ why: 'idle', decision: 'wait' })
      await submit($)
      expect(world.asked).toHaveLength(1)
    }
  )

  // Why the delay and not a wait: an hour of mock time is one hook on the 10 s budget (ORCA-1832).
  const IDLE_AFTER = { '1h': 60 * MINUTE + 5000, '5m': 5 * MINUTE + 5000 } as const
  for (const [ttl, other] of [
    ['1h', '5m'],
    ['5m', '1h']
  ] as const) {
    test(`arms the idle check just past a ${ttl} TTL`, ACTIVE, async ($, on) => {
      const afters: number[] = []
      const world = { ...withHaiku([200_000], verdict('wait')), ttl }
      const clock = await start($, recordingAfters(on, afters), world)
      await turnEnd($, clock)
      expect(afters).toContain(IDLE_AFTER[ttl])
      expect(afters).not.toContain(IDLE_AFTER[other])
    })
  }
})

describe('the safety ceiling', () => {
  test(
    'compacts past it at any turn end without asking, the judge off',
    NO_JUDGE,
    async ($, on) => {
      const world = withHaiku([260_000], verdict('wait'))
      const clock = await start($, on, world)
      await turnEnd($, clock)
      expect(world.asked).toEqual([])
      expect(world.compacts).toHaveLength(1)
      expect(world.statuses.at(-1)).toBe('context 200k → 14k (safety ceiling)')
      expect(rows(world).at(-1)).toMatchObject({
        why: 'ceiling',
        source: 'ceiling',
        outcome: 'compacted'
      })
    }
  )

  test('with the judge off, a task boundary under it compacts nothing', NO_JUDGE, async ($, on) => {
    const world = withHaiku([200_000], verdict('compact'))
    const clock = await start($, on, world)
    await bash($, WORKER_DONE)
    await turnEnd($, clock)
    expect(world.asked).toEqual([])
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
        'context 850k (safety ceiling; compaction did not run: headless)'
      )
      expect(rows(world)).toEqual([
        expect.objectContaining({ outcome: 'failed', reason: 'headless' })
      ])
    }
  )

  test('steps back when another steward compacted first', ACTIVE, async ($, on) => {
    // Why: Jev's steward at the same boundary lands first; the re-read sees the smaller context.
    const world = withHaiku([260_000, 15_000], verdict('compact'))
    const clock = await start($, on, world)
    await turnEnd($, clock)
    expect(world.compacts).toEqual([])
    expect(rows(world).at(-1)).toMatchObject({ outcome: 'failed', reason: 'compacted elsewhere' })
  })
})

describe('where the context steward never acts', () => {
  test("ignores a subagent's report and a subagent's turn end", ACTIVE, async ($, on) => {
    const world = withHaiku([200_000], verdict('compact'))
    const clock = await start($, on, world)
    await bash($, WORKER_DONE, 'agent-1')
    await turnEnd($, clock)
    await bash($, WORKER_DONE)
    await turnEnd($, clock, { agentId: 'agent-1' })
    expect(world.compacts).toEqual([])
  })

  test('never compacts a session Orca did not launch in a pane', ACTIVE, async ($, on) => {
    const world = withHaiku([900_000], verdict('compact'))
    world.role = 'lead'
    const clock = await start($, on, world)
    await bash($, WORKER_DONE)
    await turnEnd($, clock)
    expect(world.compacts).toEqual([])
  })

  test(
    'does nothing when the account turned it off',
    { options: { contextSteward: 'off' } },
    async ($, on) => {
      const world = withHaiku([900_000], verdict('compact'))
      const clock = await start($, on, world)
      await bash($, WORKER_DONE)
      await turnEnd($, clock)
      expect(world.compacts).toEqual([])
      expect(world.asked).toEqual([])
      expect(world.memory.contextSteward).toBeUndefined()
    }
  )
})

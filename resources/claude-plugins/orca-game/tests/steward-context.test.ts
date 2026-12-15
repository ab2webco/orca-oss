// Runs under `claude plugin test`: the context steward compacts a member at a task boundary (ORCA-1714).
import { describe, expect } from 'claude-code/testing'
import { test } from './test-budget'
import { bash, start, turnEnd, WORKER_DONE, worldOf } from './steward-context-world'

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

  test('never compacts a session Orca did not launch in a pane', ACTIVE, async ($, on) => {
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

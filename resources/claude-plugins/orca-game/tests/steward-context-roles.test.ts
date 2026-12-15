// Runs under `claude plugin test`: the lead and plain Orca panes compact at a task boundary too (ORCA-1753).
import { describe, expect } from 'claude-code/testing'
import { test } from './test-budget'
import { bash, start, turnEnd, WORKER_DONE, worldOf, type World } from './steward-context-world'

const ACTIVE = { options: { contextSteward: 'active', contextThresholdK: 120 } }
const lead = (tokens: number[]): World => ({
  ...worldOf(tokens, ''),
  paneKey: 'pane-1',
  isLead: true,
  window: 400_000
})
const pane = (tokens: number[]): World => ({
  ...worldOf(tokens, ''),
  paneKey: 'pane-2',
  window: 400_000
})
type Row = { role: string; why: string; boundary: string | null; outcome: string }

describe('the context steward in the lead and plain panes', () => {
  test('compacts the lead after a merge past half its window', ACTIVE, async ($, on) => {
    const world = lead([250_000])
    const clock = await start($, on, world)
    await bash($, 'orca game merge 1925')
    await turnEnd($, clock)
    expect(world.compacts).toHaveLength(1)
    // Why: the lead keeps leading after the summary, with its watch and members in flight.
    expect(world.compacts[0]?.instructions).toContain('orca game lead')
    expect(world.compacts[0]?.instructions).toContain('oq_')
    const log = world.memory.contextSteward as Row[]
    expect(log.at(-1)).toMatchObject({
      role: 'lead',
      why: 'task-closed',
      boundary: 'pr-merged',
      outcome: 'compacted'
    })
  })

  test(
    "leaves the lead past the account's threshold but below half its window",
    ACTIVE,
    async ($, on) => {
      const world = lead([180_000])
      const clock = await start($, on, world)
      await bash($, 'gh pr merge 1925 --squash')
      await turnEnd($, clock)
      expect(world.compacts).toEqual([])
    }
  )

  test(
    "never takes a member's report or a watch read as the lead's boundary",
    ACTIVE,
    async ($, on) => {
      const world = lead([300_000])
      const clock = await start($, on, world)
      await bash($, WORKER_DONE)
      await bash($, 'orca game state --json')
      await turnEnd($, clock)
      expect(world.compacts).toEqual([])
    }
  )

  test('compacts the lead at any turn end past 80% of its window', ACTIVE, async ($, on) => {
    const world = lead([330_000])
    const clock = await start($, on, world)
    await turnEnd($, clock)
    expect(world.compacts).toHaveLength(1)
    const log = world.memory.contextSteward as Row[]
    expect(log.at(-1)).toMatchObject({ role: 'lead', why: 'hard-limit', boundary: null })
  })

  test('never compacts the lead when its turn was interrupted', ACTIVE, async ($, on) => {
    const world = lead([330_000])
    const clock = await start($, on, world)
    await bash($, 'orca game merge 1925')
    await turnEnd($, clock, { isAborted: true })
    expect(world.compacts).toEqual([])
  })

  test('compacts a plain pane after it opens a PR past the threshold', ACTIVE, async ($, on) => {
    const world = pane([150_000])
    const clock = await start($, on, world)
    await bash($, 'gh pr create --fill')
    await turnEnd($, clock)
    expect(world.compacts).toHaveLength(1)
    expect(world.compacts[0]?.instructions).toContain('PR opened or merged')
    const log = world.memory.contextSteward as Row[]
    expect(log.at(-1)).toMatchObject({ role: 'pane', boundary: 'pr-opened' })
  })

  test('leaves a plain pane mid-task below the hard limit', ACTIVE, async ($, on) => {
    const world = pane([300_000])
    const clock = await start($, on, world)
    await bash($, 'npm test')
    await turnEnd($, clock)
    expect(world.compacts).toEqual([])
  })
})

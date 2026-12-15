// Runs under `claude plugin test`: the lead and plain Orca panes compact at a task boundary too (ORCA-1753).
import { describe, expect } from 'claude-code/testing'
import { test } from './test-budget'
import { bash, start, turnEnd, WORKER_DONE, worldOf, type World } from './steward-context-world'

const ACTIVE = { options: { contextSteward: 'active', contextThresholdK: 120 } }
// Why both windows: Claude Code 2.1.347 reports the model's 1M as context.window and the managed
// 400k settings window only as the breakdown's rawMaxTokens (live probe, ORCA-1753 review).
const WINDOWS = { window: 1_000_000, compactWindow: 400_000 }
const lead = (tokens: number[]): World => ({
  ...worldOf(tokens, ''),
  paneKey: 'pane-1',
  isLead: true,
  ...WINDOWS
})
const pane = (tokens: number[]): World => ({
  ...worldOf(tokens, ''),
  paneKey: 'pane-2',
  ...WINDOWS
})
const ASK = 'orca orchestration ask --from term_1 --question "Merge #1925?" --timeout-ms 600000'
const notification = (id: string) =>
  `<task-notification>\n<task-id>${id}</task-id>\n<status>completed</status>\n</task-notification>`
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
    expect(log.at(-1)).toMatchObject({
      role: 'lead',
      why: 'hard-limit',
      boundary: null,
      window: 400_000
    })
  })

  test(
    'never compacts the lead while its backgrounded ask waits, then does once it returns',
    ACTIVE,
    async ($, on) => {
      const world = { ...lead([250_000]), toolResult: { stdout: '', backgroundTaskId: 'bg1' } }
      const clock = await start($, on, world)
      await bash($, 'orca game merge 1925')
      await bash($, ASK)
      await turnEnd($, clock)
      expect(world.compacts).toEqual([])
      await $.turn.start({ text: notification('bg1'), turnId: 't2' } as never)
      await turnEnd($, clock)
      expect(world.compacts).toHaveLength(1)
      const log = world.memory.contextSteward as Row[]
      // Why task-closed: the merge before the ask still closes the task once the answer is read.
      expect(log.at(-1)).toMatchObject({ role: 'lead', why: 'task-closed', boundary: 'pr-merged' })
    }
  )

  test(
    "goes back to compacting once a waiting ask's timeout has surely passed",
    ACTIVE,
    async ($, on) => {
      const world = { ...lead([330_000]), toolResult: { stdout: '', backgroundTaskId: 'bg2' } }
      const clock = await start($, on, world)
      await bash($, ASK)
      await turnEnd($, clock)
      expect(world.compacts).toEqual([])
      await clock.advance(11 * 60_000)
      await turnEnd($, clock)
      expect(world.compacts).toHaveLength(1)
    }
  )

  test('takes a foreground ask that returned as no wait', ACTIVE, async ($, on) => {
    const world = lead([330_000])
    const clock = await start($, on, world)
    await bash($, ASK)
    await turnEnd($, clock)
    expect(world.compacts).toHaveLength(1)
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
    // Why: a plain pane's boundary is its own PR alone, never a lead's queue or merge command.
    await bash($, 'orca game queue 1925')
    await turnEnd($, clock)
    expect(world.compacts).toEqual([])
  })
})

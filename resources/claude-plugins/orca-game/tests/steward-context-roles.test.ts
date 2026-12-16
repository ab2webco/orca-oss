// Runs under `claude plugin test`: Haiku decides for the lead and plain Orca panes too (ORCA-1753, ORCA-1768).
import { describe, expect } from 'claude-code/testing'
import { test } from './test-budget'
import {
  bash,
  start,
  turnEnd,
  verdict,
  WORKER_DONE,
  worldOf,
  type World
} from './steward-context-world'

const ACTIVE = { options: { contextSteward: 'active' } }
// Why both windows: Claude Code 2.1.347 reports the model's 1M as context.window and the managed
// 400k settings window only as the breakdown's rawMaxTokens (live probe, ORCA-1753 review).
const WINDOWS = { window: 1_000_000, compactWindow: 400_000 }
const lead = (tokens: number[]): World => ({
  ...worldOf(tokens, ''),
  paneKey: 'pane-1',
  isLead: true,
  haiku: [verdict('compact', 'merged, nothing in flight', 'members in flight')],
  ...WINDOWS
})
const pane = (tokens: number[]): World => ({
  ...worldOf(tokens, ''),
  paneKey: 'pane-2',
  haiku: [verdict('compact', 'PR opened', 'the PR number')],
  ...WINDOWS
})
const ASK = 'orca orchestration ask --from term_1 --question "Merge #1925?" --timeout-ms 600000'
const notification = (id: string) =>
  `<task-notification>\n<task-id>${id}</task-id>\n<status>completed</status>\n</task-notification>`
type Row = {
  role: string
  why: string
  boundary: string | null
  outcome: string
  source?: string
}

describe('the context steward in the lead and plain panes', () => {
  test(
    'asks Haiku after the lead merges, and compacts with the lead brief',
    ACTIVE,
    async ($, on) => {
      const world = lead([200_000])
      const clock = await start($, on, world)
      await bash($, 'orca game merge 1925')
      await turnEnd($, clock)
      expect(world.asked[0]).toContain('the lead agent coordinating member agents')
      expect(world.asked[0]).toContain('(pr-merged)')
      expect(world.compacts).toHaveLength(1)
      // Why: the lead keeps leading after the summary, with its watch and members in flight.
      expect(world.compacts[0]?.instructions).toContain('orca game lead')
      expect(world.compacts[0]?.instructions).toContain('oq_')
      expect(world.compacts[0]?.instructions).toContain('Focus: members in flight')
      const log = world.memory.contextSteward as Row[]
      expect(log.at(-1)).toMatchObject({
        role: 'lead',
        why: 'task-boundary',
        boundary: 'pr-merged',
        source: 'haiku',
        outcome: 'compacted'
      })
    }
  )

  test(
    "never takes a member's report or a watch read as the lead's boundary",
    ACTIVE,
    async ($, on) => {
      const world = lead([200_000])
      const clock = await start($, on, world)
      await bash($, WORKER_DONE)
      await bash($, 'orca game state --json')
      await turnEnd($, clock)
      expect(world.asked).toEqual([])
      expect(world.compacts).toEqual([])
    }
  )

  test(
    'compacts the lead past the ceiling, kept under 80% of its window',
    ACTIVE,
    async ($, on) => {
      const world = { ...lead([245_000]), compactWindow: 300_000 }
      const clock = await start($, on, world)
      await turnEnd($, clock)
      expect(world.asked).toEqual([])
      expect(world.compacts).toHaveLength(1)
      const log = world.memory.contextSteward as Row[]
      expect(log.at(-1)).toMatchObject({
        role: 'lead',
        why: 'ceiling',
        boundary: null,
        window: 300_000,
        ceiling: 240_000
      })
    }
  )

  test(
    'never acts while its backgrounded ask waits, then asks Haiku once it returns',
    ACTIVE,
    async ($, on) => {
      const world = { ...lead([200_000]), toolResult: { stdout: '', backgroundTaskId: 'bg1' } }
      const clock = await start($, on, world)
      await bash($, 'orca game merge 1925')
      await bash($, ASK)
      await turnEnd($, clock)
      expect(world.asked).toEqual([])
      await $.turn.start({ text: notification('bg1'), turnId: 't2' } as never)
      await turnEnd($, clock)
      expect(world.compacts).toHaveLength(1)
      const log = world.memory.contextSteward as Row[]
      // Why the merge: the merge before the ask still closes the task once the answer is read.
      expect(log.at(-1)).toMatchObject({
        role: 'lead',
        why: 'task-boundary',
        boundary: 'pr-merged'
      })
    }
  )

  test(
    "goes back to the ceiling once a waiting ask's timeout has surely passed",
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

  test('never acts for the lead when its turn was interrupted', ACTIVE, async ($, on) => {
    const world = lead([330_000])
    const clock = await start($, on, world)
    await bash($, 'orca game merge 1925')
    await turnEnd($, clock, { isAborted: true })
    expect(world.asked).toEqual([])
    expect(world.compacts).toEqual([])
  })

  test('asks Haiku after a plain pane opens a PR, and compacts', ACTIVE, async ($, on) => {
    const world = pane([150_000])
    const clock = await start($, on, world)
    await bash($, 'gh pr create --fill')
    await turnEnd($, clock)
    expect(world.asked[0]).toContain("an agent working in the person's own terminal")
    expect(world.compacts).toHaveLength(1)
    expect(world.compacts[0]?.instructions).toContain('Focus: the PR number')
    const log = world.memory.contextSteward as Row[]
    expect(log.at(-1)).toMatchObject({ role: 'pane', boundary: 'pr-opened', source: 'haiku' })
  })

  test('leaves a plain pane mid-task under the ceiling alone', ACTIVE, async ($, on) => {
    const world = pane([240_000])
    const clock = await start($, on, world)
    await bash($, 'npm test')
    // Why: a plain pane's boundary is its own PR alone, never a lead's queue or merge command.
    await bash($, 'orca game queue 1925')
    await turnEnd($, clock)
    expect(world.asked).toEqual([])
    expect(world.compacts).toEqual([])
  })
})

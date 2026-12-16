// Runs under `claude plugin test`: each context decision lands in the member's steward log (ORCA-1768).
import { describe, expect } from 'claude-code/testing'
import { test } from './test-budget'
import {
  bash,
  start,
  step,
  turnEnd,
  turnStart,
  verdict,
  WORKER_DONE,
  worldOf
} from './steward-context-world'

const PLAN = [{ phase: 'map', model: 'claude-opus-5-5', effort: 'medium', why: 'read first' }]
type Decision = { moment: string; source: string; why: string; cache?: { why: string } }
const contextDecisions = (memory: Record<string, unknown>): Decision[] => {
  const record = (memory.steward as Record<string, { decisions: Decision[] }> | undefined)?.s1
  return (record?.decisions ?? []).filter((one) => one.moment === 'context')
}

describe('the context steward in the steward log', () => {
  test(
    "logs Haiku's compact now with its why",
    { options: { contextSteward: 'active' } },
    async ($, on) => {
      const world = {
        ...worldOf([200_000]),
        haiku: [verdict('compact', 'PR open, task done')],
        plan: PLAN
      }
      const clock = await start($, on, world)
      await turnStart($)
      await step($)
      await clock.settle()
      await bash($, WORKER_DONE)
      await turnEnd($, clock)
      expect(contextDecisions(world.memory).at(-1)).toMatchObject({
        source: 'haiku',
        why: 'compact now (task-boundary worker-done, 200k → 14k, compacted): PR open, task done',
        cache: { why: 'compact' }
      })
    }
  )

  test(
    'logs the safety ceiling as itself, not as a missing verdict',
    { options: { contextSteward: 'active', contextJudge: 'off' } },
    async ($, on) => {
      const world = { ...worldOf([260_000]), plan: PLAN }
      const clock = await start($, on, world)
      await turnStart($)
      await step($)
      await clock.settle()
      await turnEnd($, clock)
      expect(contextDecisions(world.memory).at(-1)).toMatchObject({
        source: 'ceiling',
        why: 'safety ceiling (ceiling, 260k → 14k, compacted)',
        cache: { why: 'ceiling' }
      })
    }
  )
})

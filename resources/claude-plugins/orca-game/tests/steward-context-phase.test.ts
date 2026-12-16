// Runs under `claude plugin test`: a phase change is a moment the context steward asks Haiku (ORCA-1768).
import { describe, expect } from 'claude-code/testing'
import { test } from './test-budget'
import { start, step, turnEnd, turnStart, verdict, worldOf } from './steward-context-world'

const ACTIVE = { options: { contextSteward: 'active' } }

describe('the context steward at a phase change', () => {
  test('asks when the first turn moved the member to another phase', ACTIVE, async ($, on) => {
    const world = {
      ...worldOf([200_000]),
      haiku: [verdict('wait', 'mid-task, still editing')],
      plan: [{ phase: 'map', model: 'claude-opus-5-5', effort: 'medium', why: 'read first' }]
    }
    const clock = await start($, on, world)
    await turnStart($)
    await step($)
    await clock.settle()

    await $.tool.call({ tool: 'Read', file_path: '/w/docs/a.md' } as never)
    await $.tool.call({ tool: 'Write', file_path: '/w/src/a.ts' } as never)
    await turnEnd($, clock)
    expect(world.asked).toHaveLength(1)
    expect(world.asked[0]).toContain('the work moved to another phase')
    expect((world.memory.contextSteward as unknown[] | undefined)?.at(-1)).toMatchObject({
      why: 'phase-change',
      decision: 'wait'
    })
  })
})

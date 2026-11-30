import { describe, expect, it } from 'vitest'
import { AGENT_TOOL_STEPS_MAX, nextAgentToolSteps } from './agent-tool-steps'

const tool = (toolName?: string, toolInput?: string) => ({ toolName, toolInput })

// ORCA-1148 (P3): the Activity detail's Historial lists the tools an agent finished.
describe('nextAgentToolSteps', () => {
  it('keeps the previous tool once the agent moves on to another', () => {
    expect(
      nextAgentToolSteps(undefined, tool('Read', 'a.md'), tool('Bash', 'npm test'), 1)
    ).toEqual([{ tool: 'Read', detail: 'a.md', at: 1 }])
  })

  it('keeps the last tool when the turn ends with no tool', () => {
    expect(nextAgentToolSteps([], tool('Edit', 'b.ts'), tool(), 1)).toEqual([
      { tool: 'Edit', detail: 'b.ts', at: 1 }
    ])
  })

  it('adds nothing while the same tool keeps reporting, or when there was no tool', () => {
    const held = [{ tool: 'Read', detail: 'a.md', at: 0 }]
    expect(nextAgentToolSteps(held, tool('Bash', 'ls'), tool('Bash', 'ls'), 1)).toBe(held)
    expect(nextAgentToolSteps(held, tool(), tool('Bash', 'ls'), 1)).toBe(held)
  })

  it('keeps a step with no input as the bare tool', () => {
    expect(nextAgentToolSteps(undefined, tool('WebSearch'), tool(), 1)).toEqual([
      { tool: 'WebSearch', detail: null, at: 1 }
    ])
  })

  it('leaves out the question tool: it is a wait, not a step', () => {
    expect(nextAgentToolSteps([], tool('AskUserQuestion', '{}'), tool(), 1)).toEqual([])
  })

  it(`keeps only the newest ${AGENT_TOOL_STEPS_MAX}`, () => {
    let steps = nextAgentToolSteps(undefined, tool('Read', '0'), tool(), 0)
    for (let i = 1; i < AGENT_TOOL_STEPS_MAX + 3; i++) {
      steps = nextAgentToolSteps(steps, tool('Read', String(i)), tool(), i)
    }
    expect(steps).toHaveLength(AGENT_TOOL_STEPS_MAX)
    expect(steps.at(-1)).toEqual({
      tool: 'Read',
      detail: String(AGENT_TOOL_STEPS_MAX + 2),
      at: AGENT_TOOL_STEPS_MAX + 2
    })
  })
})

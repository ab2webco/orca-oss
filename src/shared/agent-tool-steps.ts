import { isAskUserQuestionTool } from './agent-question-answered-intent'
import type { AgentToolStep } from './agent-status-types'

/** Why 8: the Activity detail shows a short trail, and each entry lives in every status update. */
export const AGENT_TOOL_STEPS_MAX = 8

type ToolFields = { toolName?: string; toolInput?: string }

/** The finished tools so far: `previous`'s tool is done at `at`, once `next` names another or none. */
export function nextAgentToolSteps(
  held: readonly AgentToolStep[] | undefined,
  previous: ToolFields,
  next: ToolFields,
  at: number
): AgentToolStep[] {
  const steps = (held ?? []) as AgentToolStep[]
  const { toolName, toolInput } = previous
  if (!toolName || isAskUserQuestionTool(toolName)) {
    return steps
  }
  if (next.toolName === toolName && next.toolInput === toolInput) {
    return steps
  }
  return [...steps, { tool: toolName, detail: toolInput || null, at }].slice(-AGENT_TOOL_STEPS_MAX)
}

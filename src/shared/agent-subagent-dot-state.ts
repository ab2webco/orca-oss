import type { AgentSubagentState } from './agent-status/contracts/agent-status-subagent-snapshot'

export type AgentSubagentDotState = Exclude<AgentSubagentState, 'unverifiable'>

/** A child whose status feed cannot be confirmed reads as quiet, as upstream's rows show it. */
export function subagentDotState(state: AgentSubagentState): AgentSubagentDotState {
  return state === 'unverifiable' ? 'idle' : state
}

import type {
  AgentSubagentSnapshot,
  AgentSubagentState
} from '../../../../shared/agent-status-types'

/** One subagent as its nested Team row shows it; null fields are ones its hooks did not name. */
export type TeamHelper = {
  id: string
  agentType: string | null
  task: string | null
  model: string | null
  state: AgentSubagentState
  /** When it started, ms on its host's clock; null when unknown. */
  startedAt: number | null
}

export type TeamHelpers = { running: number; helpers: TeamHelper[] }

/** A member's subagents as the card shows them: helpers inside its session, never members. */
export function teamHelpersOf(
  subagents: readonly AgentSubagentSnapshot[] | undefined
): TeamHelpers {
  const helpers = (subagents ?? []).map(
    (one): TeamHelper => ({
      id: one.id,
      agentType: one.agentType || null,
      task: one.description || null,
      model: one.model || null,
      state: one.state,
      startedAt: one.startedAt > 0 ? one.startedAt : null
    })
  )
  return { running: helpers.filter((one) => one.state === 'working').length, helpers }
}

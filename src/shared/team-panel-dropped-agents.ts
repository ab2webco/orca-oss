import { ticketOfMember } from './orchestrator-game-member-next'
import type { OrchestratorGameState } from './orchestrator-game-state'
import { teamHostOf } from './team-panel-host'
import type { TeamHost } from './team-panel-model-types'

/** A session the lead dropped that still runs, out of the team until `game adopt` (ORCA-1485). */
export type TeamDroppedAgent = {
  paneKey: string
  /** The name `game adopt` takes: the agent's own, else its ticket. */
  name: string
  ticket: string | null
  host: TeamHost
  branch: string | null
}

export function teamDroppedAgentsOf(
  state: Pick<OrchestratorGameState, 'droppedAgents'>
): TeamDroppedAgent[] {
  return (state.droppedAgents ?? []).map((agent) => {
    const ticket = ticketOfMember(agent)
    return {
      paneKey: agent.paneKey,
      name: agent.displayName ?? ticket ?? agent.worktree?.displayName ?? agent.paneKey,
      ticket,
      host: teamHostOf(agent),
      branch: agent.worktree?.branch?.replace(/^refs\/heads\//, '') ?? null
    }
  })
}

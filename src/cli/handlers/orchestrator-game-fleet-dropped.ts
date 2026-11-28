import { ticketOfMember } from '../../shared/orchestrator-game-fleet-verbs'
import type { OrchestratorGameState } from '../../shared/orchestrator-game-state'

/** A session the lead dropped that still runs: out of the fleet table until `game adopt` (ORCA-1485). */
export type GameFleetDroppedRow = {
  name: string
  ticket: string | null
  host: string | null
  branch: string | null
}

/** The fleet's `dropped` field, absent when the lead dropped nothing that still runs. */
export function gameFleetDroppedOf(state: Pick<OrchestratorGameState, 'droppedAgents'>): {
  dropped?: GameFleetDroppedRow[]
} {
  const dropped = (state.droppedAgents ?? []).map((agent) => ({
    name: agent.displayName ?? agent.paneKey,
    ticket: ticketOfMember(agent),
    host: agent.remote?.host ?? null,
    branch: agent.worktree?.branch ?? null
  }))
  return dropped.length > 0 ? { dropped } : {}
}

export const formatFleetDropped = (dropped: readonly GameFleetDroppedRow[] = []): string[] =>
  dropped.length === 0
    ? []
    : [
        `Dropped: ${dropped.length} · still running, out of the fleet · \`orca game adopt <name>\` brings one back`,
        ...dropped.map(
          (one) =>
            `${one.name}${one.ticket && one.ticket !== one.name ? ` (${one.ticket})` : ''} on ${one.host ?? 'local'}${one.branch ? ` · ${one.branch}` : ''}`
        )
      ]

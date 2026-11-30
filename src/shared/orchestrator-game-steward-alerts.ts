import { gameFleetMembersOf, ticketOfMember } from './orchestrator-game-fleet-verbs'
import { gameStewardOffPlanOf } from './orchestrator-game-member-steward'
import type { GameAgent } from './orchestrator-game-state'
import { teamStewardPickText } from './team-panel-steward'

/**
 * A member whose Orca steward left the lead's plan (ORCA-1387): one `watch --lead` line per member
 * and phase. Local and remote members alike; a host too old to send its steward gives none.
 */
export function stewardOffPlanAlertsOf(
  state: Parameters<typeof gameFleetMembersOf>[0]
): { key: string; line: string }[] {
  return gameFleetMembersOf(state).flatMap((agent: GameAgent) => {
    const steward = agent.steward
    // Why not while it stands down: Jev's router or the person picks then, not the steward.
    const off = steward && !steward.standDown ? gameStewardOffPlanOf(steward) : null
    if (!steward || !off) {
      return []
    }
    const who = ticketOfMember(agent) ?? steward.ticket ?? agent.displayName ?? agent.paneKey
    const phase = off.phase ?? steward.phase ?? 'no phase'
    return [
      {
        key: `off-plan:${agent.paneKey}:${phase}`,
        line: `${who} off the plan: ${phase} on ${teamStewardPickText(off.to)}, ${off.source}: ${off.why}`
      }
    ]
  })
}

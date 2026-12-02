import {
  gameFleetMembersOf,
  ticketOfMember,
  type GameFleetInput
} from './orchestrator-game-fleet-verbs'
import type { GameLeadAlert } from './orchestrator-game-lead-alerts'
import { remoteNextOf } from './orchestrator-game-member-next'

// Why by pane, not ticket: a relaunch can fail while the first failed start is still listed (ORCA-1398).
export function startFailedAlertsOf(state: GameFleetInput): GameLeadAlert[] {
  const members = gameFleetMembersOf(state)
  // Why: a relaunch makes a new task, so the refused first one stays listed beside it (ORCA-1535).
  const started = new Set(
    members.flatMap((agent) => (agent.remote?.startFailed ? [] : [ticketOfMember(agent)]))
  )
  return members.flatMap((agent) => {
    const ticket = ticketOfMember(agent)
    const next =
      agent.remote?.startFailed && !(ticket && started.has(ticket))
        ? remoteNextOf(agent, ticket)
        : null
    const who = ticket ?? agent.displayName ?? agent.paneKey
    return next ? [{ key: `start-failed:${agent.paneKey}`, line: `${who} ${next}` }] : []
  })
}

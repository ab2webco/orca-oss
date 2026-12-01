import {
  gameFleetMembersOf,
  mergeQueuedOf,
  ticketOfMember,
  type GameFleetInput
} from './orchestrator-game-fleet-verbs'
import type { OrchestratorGameState } from './orchestrator-game-state'

/**
 * `watch --lead`'s line when a member's PR becomes ready to merge, or ready for the person's
 * yes, under the shared readiness rule (ORCA-1517). The head is in the key: a push is news again.
 */
export function readyToMergeAlertsOf(
  state: GameFleetInput & Pick<OrchestratorGameState, 'project'>
): { key: string; line: string }[] {
  const queued = mergeQueuedOf(state)
  return gameFleetMembersOf(state).flatMap((agent) => {
    const review = agent.review
    const ready = review?.ready
    if (agent.found || !review || !ready || ready.verdict === 'blocked' || queued.has(review.url)) {
      return []
    }
    const who = ticketOfMember(agent) ?? agent.displayName ?? agent.paneKey
    const line = ready.verdict === 'ready' ? `${ready.why}: queue it.` : ready.why
    return [
      {
        key: `ready:${review.url}:${review.headSha ?? ''}:${ready.verdict}`,
        line: `${who} ${line}`
      }
    ]
  })
}

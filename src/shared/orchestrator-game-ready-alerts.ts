import {
  gameFleetMembersOf,
  mergeQueuedOf,
  ticketOfMember,
  type GameFleetInput
} from './orchestrator-game-fleet-verbs'
import { isStaleHead } from './orchestrator-game-member-pr-alerts'
import type { OrchestratorGameState } from './orchestrator-game-state'

type ReadyAlert = {
  key: string
  line: string
  quiet?: true
  subjects?: string[]
  held?: true
}

const READY_VERDICTS = ['ready', 'owner'] as const

const readyKeyOf = (url: string, head: string | undefined, verdict: string): string =>
  `ready:${url}:${head ?? ''}:${verdict}`

/** A PR at the head it was queued at, so a queue the next read misses does not make it news (ORCA-1616). */
export const queuedHeadOf = (url: string, head: string | undefined): string =>
  `${url}@${head ?? ''}`

// Why remember: a later read can miss the queue (low budget, or the entry left) while the PR waits at that head.
export function rememberQueuedHeads(
  state: Pick<GameFleetInput, 'agents'> & Pick<OrchestratorGameState, 'project'>,
  queuedHeads: Set<string>
): void {
  const queued = mergeQueuedOf(state)
  const heads = new Set(
    state.agents.flatMap((agent) =>
      agent.review ? [queuedHeadOf(agent.review.url, agent.review.headSha)] : []
    )
  )
  for (const head of queuedHeads) {
    if (!heads.has(head)) {
      queuedHeads.delete(head)
    }
  }
  for (const agent of state.agents) {
    if (agent.review && queued.has(agent.review.url)) {
      queuedHeads.add(queuedHeadOf(agent.review.url, agent.review.headSha))
    }
  }
}

/**
 * `watch --lead`'s line when a member's PR becomes ready to merge, or ready for the person's
 * yes, under the shared readiness rule (ORCA-1517). The head is in the key: a push is news again.
 * A PR queued at its head was handled: its keys stay held, quiet, so it never prints again there.
 */
export function readyToMergeAlertsOf(
  state: GameFleetInput & Pick<OrchestratorGameState, 'project'>,
  queuedHeads: ReadonlySet<string> = new Set()
): ReadyAlert[] {
  const queued = mergeQueuedOf(state)
  return gameFleetMembersOf(state).flatMap((agent): ReadyAlert[] => {
    const review = agent.review
    if (agent.found || !review) {
      return []
    }
    if (queued.has(review.url) || queuedHeads.has(queuedHeadOf(review.url, review.headSha))) {
      return READY_VERDICTS.map((verdict) => ({
        key: readyKeyOf(review.url, review.headSha, verdict),
        line: `PR #${review.number} queued at its head`,
        quiet: true
      }))
    }
    const ready = review.ready
    if (!ready || ready.verdict === 'blocked' || isStaleHead(state, review)) {
      return []
    }
    const who = ticketOfMember(agent) ?? agent.displayName ?? agent.paneKey
    const line = ready.verdict === 'ready' ? `${ready.why}: queue it.` : ready.why
    return [
      {
        key: readyKeyOf(review.url, review.headSha, ready.verdict),
        line: `${who} ${line}`,
        // Why held: a verdict that flaps at one head is no news (ORCA-1740).
        subjects: [`#${review.number}`, who],
        held: true
      }
    ]
  })
}

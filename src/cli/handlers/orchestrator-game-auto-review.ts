import type { RuntimeClient } from '../runtime-client'
import { mergeQueuedOf, ticketOfMember } from '../../shared/orchestrator-game-fleet-verbs'
import { gameReviewerKeyOf, reviewedTicketOf } from '../../shared/orchestrator-game-reviewer-key'
import type { OrchestratorGameState } from '../../shared/orchestrator-game-state'

/** A member's PR head autoReview starts a reviewer on. */
export type GameAutoReviewTarget = { ticket: string; url: string; number: number; headSha: string }

/** Starts `game review <ticket>` and says where; throws the refusal `game review` would print. */
export type GameAutoReviewStart = (ticket: string) => Promise<{ where: string }>

const REASON_MAX = 200

/**
 * The PRs mergePolicy.autoReview reviews now (ORCA-1520): a launched member's open PR that the one
 * readiness rule holds only for its review, not queued, with no reviewer of its ticket live, paused
 * or queued.
 */
export function gameAutoReviewTargetsOf(state: OrchestratorGameState): GameAutoReviewTarget[] {
  if (state.role !== 'lead' || !state.lead?.mergePolicy?.autoReview) {
    return []
  }
  const queued = mergeQueuedOf(state)
  const taken = new Set([
    ...state.agents.map(ticketOfMember),
    ...(state.pausedMembers ?? []).map((one) => one.ticket),
    ...(state.queuedMembers ?? []).map((one) => one.ticket)
  ])
  return state.agents.flatMap((agent) => {
    const ticket = ticketOfMember(agent)
    const review = agent.review
    if (!agent.isMember || agent.isLeader || agent.found || !ticket || !review?.headSha) {
      return []
    }
    // Why the shared rule: CI green and merge state clean are what `unreviewed` already means (ORCA-1517).
    if (review.ready?.blockedBy !== 'unreviewed' || queued.has(review.url)) {
      return []
    }
    if (reviewedTicketOf(ticket) || taken.has(gameReviewerKeyOf(ticket))) {
      return []
    }
    return [{ ticket, url: review.url, number: review.number, headSha: review.headSha }]
  })
}

const reasonOf = (error: unknown): string => {
  const text = (error instanceof Error ? error.message : String(error))
    .replace(/\s+/g, ' ')
    .replace(/[.\s]+$/, '')
    .trim()
  return text.length > REASON_MAX ? `${text.slice(0, REASON_MAX).trimEnd()}…` : text
}

/**
 * The lead watch's autoReview: one reviewer per PR head, claimed on the lead's Orca before the
 * launch so a second watch or a restarted one skips it. Returns the alert lines to print.
 */
export function gameAutoReviewTick(
  client: RuntimeClient,
  start: GameAutoReviewStart
): (state: OrchestratorGameState) => Promise<string[]> {
  // Why only for wording: a refusal repeats every retry, and the lead needs it once per reason.
  const told = new Map<string, string>()
  return async (state) => {
    const lines: string[] = []
    for (const one of gameAutoReviewTargetsOf(state)) {
      const pr = `PR #${one.number}`
      const key = `${one.url}@${one.headSha}`
      const tell = (reason: string, line: string): void => {
        if (told.get(key) !== reason) {
          told.set(key, reason)
          lines.push(`${one.ticket} ${pr} ${line}`)
        }
      }
      // Why a failed claim starts nothing: an Orca without the claim cannot keep two watches apart.
      const claim = await client
        .call<{ claimed: boolean }>('game.autoReviewClaim', { url: one.url, headSha: one.headSha })
        .then(({ result }) => ({ claimed: result.claimed === true, error: null }))
        .catch((error: unknown) => ({ claimed: false, error: reasonOf(error) }))
      if (claim.error !== null) {
        tell(
          claim.error,
          `autoReview could not claim its head on this Orca: ${claim.error}. game review ${one.number} starts its reviewer by hand.`
        )
        continue
      }
      if (!claim.claimed) {
        continue
      }
      try {
        const { where } = await start(one.ticket)
        lines.push(
          `${one.ticket} ${pr} is green with no review: autoReview started its reviewer ${where}.`
        )
      } catch (error) {
        const reason = reasonOf(error)
        tell(
          reason,
          `autoReview could not start its reviewer: ${reason}. It tries again in 15 min; game review ${one.number} starts it now.`
        )
      }
    }
    return lines
  }
}

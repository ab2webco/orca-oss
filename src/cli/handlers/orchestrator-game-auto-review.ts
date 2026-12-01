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
 * The PRs mergePolicy.autoReview reviews now (ORCA-1520): a launched member's open PR with CI green
 * and no review at its head, not queued, and no reviewer of its ticket live, paused or queued.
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
    if (!agent.isMember || agent.isLeader || agent.found || !ticket || !review) {
      return []
    }
    // Why not dirty: its author must push a new head first, and that head is what needs the review.
    const green =
      review.state === 'open' && review.ci === 'success' && review.mergeState !== 'dirty'
    if (!green || review.gate !== 'none' || !review.headSha || queued.has(review.url)) {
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
      // Why a failed claim starts nothing: an Orca without the claim cannot keep two watches apart.
      const claimed = await client
        .call<{ claimed: boolean }>('game.autoReviewClaim', { url: one.url, headSha: one.headSha })
        .then(({ result }) => result.claimed === true)
        .catch(() => false)
      if (!claimed) {
        continue
      }
      try {
        const { where } = await start(one.ticket)
        lines.push(
          `${one.ticket} ${pr} is green with no review: autoReview started its reviewer ${where}.`
        )
      } catch (error) {
        const reason = reasonOf(error)
        const key = `${one.url}@${one.headSha}`
        if (told.get(key) !== reason) {
          told.set(key, reason)
          lines.push(
            `${one.ticket} ${pr} autoReview could not start its reviewer: ${reason}. It tries again in 15 min; game review ${one.number} starts it now.`
          )
        }
      }
    }
    return lines
  }
}

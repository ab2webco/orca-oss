import type { RuntimeClient } from '../runtime-client'
import { mergeQueuedOf, ticketOfMember } from '../../shared/orchestrator-game-fleet-verbs'
import { gameReviewerKeyOf, reviewedTicketOf } from '../../shared/orchestrator-game-reviewer-key'
import type { OrchestratorGameState } from '../../shared/orchestrator-game-state'

/** A member's PR head autoReview starts a reviewer on. */
export type GameAutoReviewTarget = { ticket: string; url: string; number: number; headSha: string }

/** Starts `game review <ticket>` and says where; throws the refusal `game review` would print. */
export type GameAutoReviewStart = (ticket: string) => Promise<{ where: string }>

/**
 * Starts secondReview's reviewer on a risky PR (ORCA-1615): Codex, or a blind same-provider one
 * that takes the reviewer's own slot (`single`: why no Codex); null for a PR outside the risky areas.
 */
export type GameAutoSecondReviewStart = (
  ticket: string
) => Promise<{ where: string; single: string | null } | null>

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
  start: GameAutoReviewStart,
  startSecond?: GameAutoSecondReviewStart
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
      const second = state.lead?.mergePolicy?.secondReview
        ? await secondReviewOf(one, startSecond)
        : null
      if (second?.line) {
        lines.push(second.line)
      }
      if (second?.single) {
        continue
      }
      try {
        const { where } = await start(one.ticket)
        lines.push(
          `${one.ticket} ${pr} is green with no review: autoReview started its reviewer ${where}.`
        )
      } catch (error) {
        const reason = reasonOf(error)
        // Why no retry once the second one started: its record marks the head as reviewed.
        const next = second?.started
          ? `game review ${one.number} starts it`
          : `It tries again in 15 min; game review ${one.number} starts it now`
        tell(reason, `autoReview could not start its reviewer: ${reason}. ${next}.`)
      }
    }
    return lines
  }
}

type SecondReview = { line: string | null; started: boolean; single: boolean }

/** secondReview's reviewer, started before the plain one so a blind fallback can take its slot. */
async function secondReviewOf(
  one: GameAutoReviewTarget,
  startSecond: GameAutoSecondReviewStart | undefined
): Promise<SecondReview> {
  const pr = `${one.ticket} PR #${one.number}`
  if (!startSecond) {
    return { line: null, started: false, single: false }
  }
  try {
    const started = await startSecond(one.ticket)
    if (started === null) {
      return { line: null, started: false, single: false }
    }
    const line =
      started.single !== null
        ? `${pr} touches a risky area and no paired host can run Codex (${started.single}): autoReview started a blind same-provider reviewer ${started.where} as its review.`
        : `${pr} touches a risky area: autoReview started its Codex reviewer ${started.where}.`
    return { line, started: true, single: started.single !== null }
  } catch (error) {
    return {
      line: `${pr} autoReview could not start its second reviewer: ${reasonOf(error)}. game review ${one.number} --codex starts it.`,
      started: false,
      single: false
    }
  }
}

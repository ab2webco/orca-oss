import type { GameMergePolicy } from './orchestrator-game-merge-policy'
import { gameMergeReadyOf } from './orchestrator-game-merge-ready'
import type { GameReview, OrchestratorGameState } from './orchestrator-game-state'
import { gameTriageSettles, type GameReviewTriage } from './orchestrator-game-review-triage'

/** Reviewers whose findings the lead triages: Codex, or a same-provider blind one when no Codex host can (ORCA-1600). */
export const GAME_TRIAGED_REVIEWERS = ['codex', 'single'] as const
export type GameTriagedReviewer = (typeof GAME_TRIAGED_REVIEWERS)[number]

/** Where a member's PR stands with its independent reviewer, at the PR's current head (ORCA-1515). */
export type GameReviewGate = 'none' | 'running' | 'findings' | 'clean'

/** What keeps a green PR from the merge queue; the reviewer's ones come from `review.gate`. */
export type GameMergeBlock = 'ci' | 'merge-state' | 'unreviewed' | 'running' | 'findings'

/**
 * One readiness rule for every client (ORCA-1517): `ready` may be queued by the lead, `owner`
 * waits for the person's yes, `blocked` is not ready. `why` is one line for the lead.
 */
export type GameMergeReady = {
  verdict: 'ready' | 'owner' | 'blocked'
  blockedBy?: GameMergeBlock
  why: string
}

/** A reviewer's findings by what the author should do with them. */
export type GameReviewCounts = { actOn: number; consider: number; noted: number; dismissed: number }

/** What a reviewer reports on its worker_done envelope's optional `review` field. */
export type GameReviewReport = {
  url: string
  headSha: string
  verdict: 'findings' | 'clean'
  counts: GameReviewCounts
}

/** One reviewer dispatch on one PR head; no verdict while it runs. */
export type GameReviewRecord = {
  url: string
  headSha: string
  dispatchId: string
  startedAt: string
  verdict?: GameReviewReport['verdict']
  counts?: GameReviewCounts
  reportedAt?: string
  /** Set for a reviewer whose findings the lead triages: Codex, or the single-provider fallback (ORCA-1600). */
  reviewer?: GameTriagedReviewer
  /** The lead's decision on each finding at this head; one that settles them all opens the gate. */
  triage?: GameReviewTriage
}

// Why a cap: the file only answers for open PRs, so the oldest heads can go.
export const GAME_REVIEW_RECORDS_KEPT = 300

/** One spelling per PR or MR, so a copied URL with a slash or fragment finds its record. */
export function gameReviewUrlKeyOf(url: string): string {
  return url
    .trim()
    .replace(/[?#].*$/, '')
    .replace(/\/+$/, '')
    .toLowerCase()
}

// Why prefixes: a reviewer may report the short sha `git log --oneline` prints.
export const sameGameReviewHead = (a: string, b: string): boolean => {
  const [short, long] = a.length <= b.length ? [a, b] : [b, a]
  return short.length >= 7 && long.toLowerCase().startsWith(short.toLowerCase())
}

const sameRecord = (a: GameReviewRecord, b: Pick<GameReviewRecord, 'url' | 'dispatchId'>) =>
  a.dispatchId === b.dispatchId && gameReviewUrlKeyOf(a.url) === gameReviewUrlKeyOf(b.url)

/** The records with `next` in place of the same dispatch's record on the same PR, newest last. */
export function withGameReviewRecord(
  records: readonly GameReviewRecord[],
  next: GameReviewRecord
): GameReviewRecord[] {
  const kept = records.filter((one) => !sameRecord(one, next))
  return [...kept, next].slice(-GAME_REVIEW_RECORDS_KEPT)
}

/**
 * The gate of a PR at its current head: an open finding outweighs a running reviewer, which
 * outweighs a clean one. A record at another head, or an unknown current head, proves nothing.
 */
export function gameReviewGateOf(
  records: readonly GameReviewRecord[],
  review: { url: string; headSha?: string }
): GameReviewGate {
  const head = review.headSha
  if (!head) {
    return 'none'
  }
  const key = gameReviewUrlKeyOf(review.url)
  const here = records.filter(
    (one) => gameReviewUrlKeyOf(one.url) === key && sameGameReviewHead(one.headSha, head)
  )
  // Why a settled triage counts as clean: every finding was rejected or deferred with a reason.
  if (
    here.some((one) => one.verdict === 'findings' && !gameTriageSettles(one.triage, one.counts))
  ) {
    return 'findings'
  }
  if (here.some((one) => one.verdict === undefined)) {
    return 'running'
  }
  return here.length > 0 ? 'clean' : 'none'
}

function gatedReviewOf(
  review: GameReview,
  records: readonly GameReviewRecord[],
  policy: GameMergePolicy | undefined
): GameReview {
  const gated = { ...review, gate: gameReviewGateOf(records, review) }
  const ready = gameMergeReadyOf(gated, policy)
  return ready ? { ...gated, ready } : gated
}

/** The lead's state with each PR's gate and readiness (ORCA-1517); a member's state is left as it was. */
export function withGameReviewGates(
  state: OrchestratorGameState,
  records: readonly GameReviewRecord[]
): OrchestratorGameState {
  if (state.role !== 'lead') {
    return state
  }
  const policy = state.lead?.mergePolicy
  return {
    ...state,
    review: state.review && gatedReviewOf(state.review, records, policy),
    agents: state.agents.map((agent) =>
      agent.review ? { ...agent, review: gatedReviewOf(agent.review, records, policy) } : agent
    )
  }
}

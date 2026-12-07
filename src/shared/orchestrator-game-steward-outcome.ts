import type { HostedReviewState } from './hosted-review'
import type { GameReview } from './orchestrator-game-state'

// A member PR's outcome as the lead's Orca saw it, kept beside the ticket's steward decisions, and
// the rework it shows: a red head, a review asking for changes, a PR reopened (ORCA-1605).

export type GameStewardOutcome = {
  at: number
  url: string
  state: HostedReviewState
  /** Pushed heads whose CI failed, oldest first. */
  redHeads: string[]
  headSha: string | null
  changesRequested: boolean
  /** Review comment threads and reopens; null where the host reads none (GitLab). */
  comments: number | null
  reopens: number | null
}

export type GameStewardReworkKind = 'ci-red' | 'changes-requested' | 'review-threads' | 'reopened'

/** One rework Orca first saw at `at`; `ref` is the red or reviewed head, or the new count. */
export type GameStewardRework = {
  at: number
  kind: GameStewardReworkKind
  url: string
  ref: string | null
}

const STATES: readonly HostedReviewState[] = ['open', 'closed', 'merged', 'draft']
const SHA = /^[0-9a-f]{7,64}$/i
const RED_HEADS_MAX = 100
const URL_MAX = 300

type Shape = Record<string, unknown>
const shapeOf = (value: unknown): Shape =>
  typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Shape) : {}
const countOf = (value: unknown): number | null =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : null
const shaOf = (value: unknown): string | null =>
  typeof value === 'string' && SHA.test(value) ? value : null

/** The outcome a member's review shows now; a GitLab review has no head history, so only its head. */
export function gameStewardOutcomeOf(review: GameReview, at: number): GameStewardOutcome | null {
  const headSha = shaOf(review.headSha)
  const red = (review.ciHistory ?? [])
    .filter((one) => one.ci === 'failure')
    .map((one) => one.headSha)
  const heads = review.ci === 'failure' && headSha ? [...red, headSha] : red
  const redHeads = [...new Set(heads.flatMap((one) => shaOf(one) ?? []))].slice(-RED_HEADS_MAX)
  if (review.url.length === 0 || review.url.length > URL_MAX) {
    return null
  }
  return {
    at,
    url: review.url,
    state: review.state,
    redHeads,
    headSha,
    changesRequested: review.verdict === 'changes_requested',
    comments: review.commentCount ?? null,
    reopens: review.reopenCount ?? null
  }
}

/** Null for a line this build cannot read, which the reader skips. */
export function parseGameStewardOutcome(value: unknown): GameStewardOutcome | null {
  const raw = shapeOf(value)
  const at = countOf(raw.at)
  const state = STATES.find((one) => one === raw.state)
  const url = typeof raw.url === 'string' && raw.url.length <= URL_MAX ? raw.url : ''
  const redHeads = Array.isArray(raw.redHeads)
    ? raw.redHeads.flatMap((one) => shaOf(one) ?? [])
    : null
  const [comments, reopens] = [raw.comments, raw.reopens].map((one) =>
    one === null ? null : (countOf(one) ?? undefined)
  )
  if (
    at === null ||
    !state ||
    url === '' ||
    redHeads === null ||
    typeof raw.changesRequested !== 'boolean' ||
    comments === undefined ||
    reopens === undefined
  ) {
    return null
  }
  return {
    at,
    url,
    state,
    redHeads: redHeads.slice(-RED_HEADS_MAX),
    headSha: shaOf(raw.headSha),
    changesRequested: raw.changesRequested,
    comments,
    reopens
  }
}

export const isSameGameStewardOutcome = (a: GameStewardOutcome, b: GameStewardOutcome): boolean =>
  JSON.stringify({ ...a, at: 0 }) === JSON.stringify({ ...b, at: 0 })

/**
 * Each rework the first time a snapshot shows it, oldest first. Why counted against what was seen,
 * not the previous snapshot: two Orca reads of one PR can disagree for a poll, and a flap back is no rework.
 */
export function gameStewardReworksOf(outcomes: readonly GameStewardOutcome[]): GameStewardRework[] {
  const seen = new Map<
    string,
    { red: Set<string>; asked: Set<string>; comments: number; reopens: number }
  >()
  const reworks: GameStewardRework[] = []
  for (const one of outcomes.toSorted((a, b) => a.at - b.at)) {
    const kept = seen.get(one.url) ?? {
      red: new Set(),
      asked: new Set(),
      comments: 0,
      reopens: 0
    }
    seen.set(one.url, kept)
    const add = (kind: GameStewardReworkKind, ref: string | null) =>
      reworks.push({ at: one.at, kind, url: one.url, ref })
    for (const head of one.redHeads.filter((head) => !kept.red.has(head))) {
      kept.red.add(head)
      add('ci-red', head)
    }
    const asked = one.headSha ?? ''
    if (one.changesRequested && !kept.asked.has(asked)) {
      kept.asked.add(asked)
      add('changes-requested', one.headSha)
    }
    if (one.comments !== null && one.comments > kept.comments) {
      kept.comments = one.comments
      add('review-threads', String(one.comments))
    }
    if (one.reopens !== null && one.reopens > kept.reopens) {
      kept.reopens = one.reopens
      add('reopened', String(one.reopens))
    }
  }
  return reworks
}

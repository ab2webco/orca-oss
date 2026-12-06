import { z } from 'zod'
import { gameReviewUrlKeyOf, sameGameReviewHead } from './orchestrator-game-review-gate'
import type { GameReview, OrchestratorGameState } from './orchestrator-game-state'

// Why from CI and not a worktree: a member can fake a proof on its own machine (ORCA-1596).
// Both names match the `fix PR proof` job in .github/workflows/pr.yml.
export const GAME_PROOF_CHECK_NAME = 'fix PR proof'
export const GAME_PROOF_ARTIFACT = 'fix-pr-proof'

const Status = z.string()
const ProofTest = z.object({ path: z.string(), name: z.string(), head: Status, base: Status })

/** fix-pr-proof.json, as config/scripts/fix-pr-proof-record.mjs writes it. */
export const GameProofRecordSchema = z.object({
  version: z.literal(1),
  pr: z.number().nullable(),
  headSha: z.string().min(7),
  mergeBase: z.string(),
  enforced: z.boolean(),
  verdict: z.object({ ok: z.boolean(), reason: z.string() }),
  flagged: z.boolean(),
  tests: z.array(ProofTest)
})
export type GameProofRecord = z.infer<typeof GameProofRecordSchema>
export type GameProofTest = z.infer<typeof ProofTest>

/** What the lead's state shows of a PR's red check at its current head. */
export type GameRedCheckSummary = {
  redOnBase: number
  tests: number
  /** No new or changed test fails on the base, so none proves the change. */
  flagged: boolean
  /** A fix PR, whose CI fails when flagged; any other PR is only flagged. */
  enforced: boolean
}

export type GameRedCheckRecord = {
  url: string
  headSha: string
  runId: number
  checkedAt: string
  summary: GameRedCheckSummary
}

// Why a cap: the file only answers for open PRs, so the oldest heads can go.
const RED_CHECKS_KEPT = 300

export const isRedOnBase = (test: GameProofTest): boolean =>
  test.head === 'pass' && (test.base === 'fail' || test.base === 'unloaded')

export function gameRedCheckSummaryOf(proof: GameProofRecord): GameRedCheckSummary {
  return {
    redOnBase: proof.tests.filter(isRedOnBase).length,
    tests: proof.tests.length,
    flagged: proof.flagged,
    enforced: proof.enforced
  }
}

const sameCheck = (a: GameRedCheckRecord, b: GameRedCheckRecord): boolean =>
  gameReviewUrlKeyOf(a.url) === gameReviewUrlKeyOf(b.url) &&
  sameGameReviewHead(a.headSha, b.headSha)

/** The records with `next` in place of an earlier check of the same PR head, newest last. */
export function withGameRedCheck(
  records: readonly GameRedCheckRecord[],
  next: GameRedCheckRecord
): GameRedCheckRecord[] {
  return [...records.filter((one) => !sameCheck(one, next)), next].slice(-RED_CHECKS_KEPT)
}

/** The red check at the PR's current head; one at another head proves nothing, so a push resets it. */
export function gameRedCheckAt(
  records: readonly GameRedCheckRecord[],
  review: { url: string; headSha?: string }
): GameRedCheckSummary | undefined {
  const head = review.headSha
  if (!head) {
    return undefined
  }
  const key = gameReviewUrlKeyOf(review.url)
  // Why not findLast: shared code reaches the mobile bundle, whose Hermes lacks ES2023.
  const here = records.filter(
    (one) => gameReviewUrlKeyOf(one.url) === key && sameGameReviewHead(one.headSha, head)
  )
  return here.at(-1)?.summary
}

const FLAG_NOTE = 'red check: no new test fails on the base'

function withRedCheck(review: GameReview, records: readonly GameRedCheckRecord[]): GameReview {
  const redCheck = gameRedCheckAt(records, review)
  if (!redCheck) {
    return review
  }
  // Why on why: the lead reads it where it decides to queue, and a flagged PR is not blocked.
  const ready =
    redCheck.flagged && review.ready && review.ready.verdict !== 'blocked'
      ? { ...review.ready, why: `${review.ready.why}; ${FLAG_NOTE}` }
      : review.ready
  return ready ? { ...review, redCheck, ready } : { ...review, redCheck }
}

/** The lead's state with each PR's red check at its head; a member's state is left as it was. */
export function withGameRedChecks(
  state: OrchestratorGameState,
  records: readonly GameRedCheckRecord[]
): OrchestratorGameState {
  if (state.role !== 'lead' || records.length === 0) {
    return state
  }
  return {
    ...state,
    review: state.review && withRedCheck(state.review, records),
    agents: state.agents.map((agent) =>
      agent.review ? { ...agent, review: withRedCheck(agent.review, records) } : agent
    )
  }
}

const LISTED_TESTS = 20

const testLine = (test: GameProofTest): string =>
  `  ${test.path} › ${test.name}${test.base === 'unloaded' ? ' (did not load)' : ''}`

/** What `game.redCheck` answers: the counts, and the proof with only its tests red on the base. */
export type GameRedCheckResult = {
  url: string
  runUrl: string
  summary: GameRedCheckSummary
  proof: GameProofRecord
}

/** The lines `orca game red-check` prints: the verdict, then the tests red on the base. */
export function formatGameRedCheck({ url, runUrl, summary, proof }: GameRedCheckResult): string[] {
  const red = proof.tests.filter(isRedOnBase)
  const fix = proof.enforced ? '; this fix PR fails CI' : ''
  const more = red.length - LISTED_TESTS
  return [
    `${url} at ${proof.headSha.slice(0, 10)}, base ${proof.mergeBase.slice(0, 10)} (${runUrl})`,
    `${summary.redOnBase} of ${summary.tests} test(s) fail on the base and pass on the head.`,
    proof.flagged
      ? `FLAGGED: no new or changed test fails on the base${fix}.`
      : `CI verdict: ${proof.verdict.reason}`,
    ...red.slice(0, LISTED_TESTS).map(testLine),
    ...(more > 0 ? [`  … ${more} more in the run's ${GAME_PROOF_ARTIFACT} artifact`] : [])
  ]
}

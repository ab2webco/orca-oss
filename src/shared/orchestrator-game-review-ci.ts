import type { CheckStatus } from './github/pull-request-types'

/** A head's CI for the game: a red rollup stays red, and a workflow that has not finished keeps the rest pending (ORCA-1553). */
export function gameReviewCiOf(
  status: CheckStatus,
  waiting: readonly string[] = []
): { ci: CheckStatus; ciWaiting?: string[] } {
  return status === 'failure' || waiting.length === 0
    ? { ci: status }
    : { ci: 'pending', ciWaiting: [...waiting] }
}

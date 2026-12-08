import type { GameState } from '../types'
import { isShape, type Shape } from './game-state-shapes'

type Bucket = { remaining: number; limit: number }

const bucketOf = (value: unknown): Bucket[] =>
  isShape(value) &&
  typeof value.remaining === 'number' &&
  typeof value.limit === 'number' &&
  value.limit > 0
    ? [{ remaining: value.remaining, limit: value.limit }]
    : []

/** The bucket nearest its limit, only while Orca reports the GitHub budget low (ORCA-877). */
export const githubLowOf = (body: Shape): Pick<GameState, 'githubLow'> => {
  // Why: the mod reads its stored state back through the same parser, which has no `githubBudget`.
  const stored = bucketOf(body.githubLow)[0]
  if (stored !== undefined) {
    return { githubLow: stored }
  }
  const budget = body.githubBudget
  if (!isShape(budget) || budget.low !== true) {
    return {}
  }
  const lowest = [...bucketOf(budget.graphql), ...bucketOf(budget.core)].sort(
    (a, b) => a.remaining / a.limit - b.remaining / b.limit
  )[0]
  return lowest === undefined ? {} : { githubLow: lowest }
}

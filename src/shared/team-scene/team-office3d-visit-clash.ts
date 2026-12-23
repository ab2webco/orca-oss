import type { Office3dStep } from './team-office3d-trip'

// Why: the steward's spot right of one desk is the lead's spot left of the next, so two visits to
// neighbouring desks at once stood the two figures in one another (owner, ORCA-1692).
const APART = 1.2

const talks = (steps: readonly Office3dStep[]) =>
  steps.flatMap((s) => (s.kind === 'hold' && s.note ? [s] : []))

/**
 * When `other` is done talking near where `trip` talks at the same time: the end of the last such
 * talk of `other`, or null when the two never stand within a body of each other while talking.
 */
export function office3dVisitClashEnd(
  trip: readonly Office3dStep[],
  other: readonly Office3dStep[]
): number | null {
  let end: number | null = null
  for (const a of talks(trip)) {
    for (const b of talks(other)) {
      const overlap = a.start < b.start + b.dur && b.start < a.start + a.dur
      const near =
        Math.round(a.floor) === Math.round(b.floor) &&
        Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1]) < APART
      if (overlap && near) {
        end = Math.max(end ?? -Infinity, b.start + b.dur)
      }
    }
  }
  return end
}

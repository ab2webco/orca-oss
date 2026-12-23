import type { DioramaPoint } from './team-diorama-layout'
import { dioramaLeadAt } from './team-diorama-lead-at'
import type { DioramaLeadRound } from './team-diorama-lead-round'
import type { DioramaGrid } from './team-diorama-nav'
import { DIORAMA_BODY_CLEAR, type DioramaRoadNet } from './team-diorama-roads'
import { dioramaTripOf } from './team-diorama-trip'

// Why each keeps off the other: the steward avoids the lead's spot when it plans, but a trip it has
// begun never moves, so the lead, planned after, gives way; and the reverse (review F3).

/** Seconds the lead speaks once it reaches a member who asked; then it stands by, quiet. */
export const DIORAMA_LEAD_LINE = 4.5

type Plan = ReturnType<typeof dioramaTripOf>
const SAMPLE = 0.05
const CLEAR_STEP = 0.5
const CLEAR_WAIT = 60
// Why a margin: checked every 50 ms, a fast walker covers 0.23 between two looks.
const MARGIN = 0.25

const apart = (p: DioramaPoint, q: DioramaPoint) =>
  Math.hypot(p[0] - q[0], p[1] - q[1]) >= DIORAMA_BODY_CLEAR + MARGIN

/** Saying its line: the steward's tell, or the lead's first seconds by the member it reached. */
const speaking = (round: DioramaLeadRound, t: number) =>
  round.steps.some(
    (s) =>
      s.kind === 'hold' &&
      s.pose === 'talk' &&
      t >= s.start &&
      t < s.start + Math.min(s.dur, DIORAMA_LEAD_LINE)
  )

/** Whether the lead and the steward come within a body in [from, to) while either speaks. */
export function dioramaLinesClash(
  lead: DioramaLeadRound,
  steward: DioramaLeadRound,
  from: number,
  to: number
): boolean {
  for (let t = from; t < to; t += SAMPLE) {
    if (
      (speaking(lead, t) || speaking(steward, t)) &&
      !apart(dioramaLeadAt(lead, t).at, dioramaLeadAt(steward, t).at)
    ) {
      return true
    }
  }
  return false
}

/** Where each steward trip says its line, while it is still to end after `after`. */
export const dioramaStewardSpotsOf = (
  stewards: readonly DioramaLeadRound[],
  after: number
): DioramaPoint[] =>
  stewards.flatMap((r) =>
    r.steps.flatMap((s) =>
      s.kind === 'hold' && s.pose === 'talk' && s.start + s.dur > after ? [s.at] : []
    )
  )

/**
 * The steward's tell spots a lead trip keeps clear of: those still to be said when it was planned.
 * Why then, not when it sets out: the next trip finds that spot again from this trip alone.
 */
export const dioramaTripTakenOf = (trip: {
  start: number
  planned?: number
  stewards?: readonly DioramaLeadRound[]
}): DioramaPoint[] => dioramaStewardSpotsOf(trip.stewards ?? [], trip.planned ?? trip.start)

/** When the last of the steward trips is back at its post. */
export const dioramaStewardsHome = (stewards: readonly DioramaLeadRound[]): number =>
  Math.max(-Infinity, ...stewards.map((r) => r.steps.at(-1)!.start))

/** Holds the lead at `at` until `until`, if that is later than its plan's clock. */
export function dioramaHoldUntil(plan: Plan, at: DioramaPoint, until: number): void {
  if (until > plan.now()) {
    const dur = until - plan.now()
    plan.push({ kind: 'hold', at, face: null, pose: 'idle', start: plan.now(), dur })
  }
}

/**
 * Lays `move` on the lead's plan from `at`, first waiting there while it, or the lead's line at
 * `speaksAt` once there, would come within a body of a steward trip while either speaks.
 */
export function dioramaMoveClear(
  plan: Plan,
  route: { roads: DioramaRoadNet; water: DioramaGrid; speed: number },
  stewards: readonly DioramaLeadRound[],
  at: DioramaPoint,
  move: (onto: Plan) => void,
  speaksAt: DioramaPoint | null
): void {
  let wait = 0
  for (; stewards.length > 0 && wait <= CLEAR_WAIT; wait += CLEAR_STEP) {
    const from = plan.now() + wait
    const probe = dioramaTripOf({ ...route, start: from })
    move(probe)
    if (speaksAt) {
      const line = { at: speaksAt, face: null, pose: 'talk' as const }
      probe.push({ kind: 'hold', ...line, start: probe.now(), dur: DIORAMA_LEAD_LINE })
    }
    const round = { steps: probe.steps, total: Infinity }
    if (!stewards.some((s) => dioramaLinesClash(round, s, from, probe.now()))) {
      break
    }
  }
  dioramaHoldUntil(plan, at, plan.now() + Math.min(wait, CLEAR_WAIT))
  move(plan)
}

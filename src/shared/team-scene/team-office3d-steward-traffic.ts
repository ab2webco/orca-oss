import type { Office3dLayout } from './team-office3d-layout'
import { office3dCabUnbook } from './team-office3d-cab-unbook'
import { office3dQueueTrial } from './team-office3d-planner'
import { office3dStewardRoundOf } from './team-office3d-steward-round'
import type { Office3dTraffic } from './team-office3d-traffic'
import { office3dVisitClashEnd } from './team-office3d-visit-clash'
import type { Office3dRound } from './team-office3d-walkers'
import { teamSceneEventsBetween } from './team-scene-events'
import type { TeamSceneInput } from './team-scene-types'

const STEWARD_QUEUE_MAX = 3
export const OFFICE3D_CLASH_TRIES = 4

/** Busy until its last step that is not sitting at its desk; sitting there is not busy. */
export const office3dBusyUntil = (round: Office3dRound, now: number): number =>
  round.steps
    .filter((s) => !(s.kind === 'hold' && s.pose === 'desk'))
    .reduce((end, s) => Math.max(end, s.start + s.dur), now)

/**
 * The steward's moves between two reads join its waiting list, at most three, the oldest dropped;
 * then the next one starts if it is free. A team without its office has none.
 */
export function office3dStewardRead(
  traffic: Office3dTraffic,
  layout: Office3dLayout,
  prev: TeamSceneInput | null,
  input: TeamSceneInput,
  now: number,
  pace: string | undefined
): void {
  if (!layout.floors.some((f) => f.stewardOffice)) {
    traffic.steward = null
    traffic.stewardWaiting = []
    return
  }
  if (!traffic.steward) {
    traffic.steward = { steps: [], total: Infinity, cab: traffic.cab! }
    traffic.stewardWaiting = []
  }
  const moves = prev
    ? teamSceneEventsBetween(prev, input).flatMap((e) =>
        e.kind === 'stewarded' ? [{ key: e.key, move: e.move }] : []
      )
    : []
  // Why at most three, the oldest dropped: an older move waiting longer is no longer news, as in
  // the 2D queue and the old visit queue (ORCA-1692).
  traffic.stewardWaiting = [...traffic.stewardWaiting, ...moves].slice(-STEWARD_QUEUE_MAX)
  office3dStewardDue(traffic, layout, now, pace)
}

/**
 * Starts the next waiting visit once the one before it has ended, booking its rides only then.
 * Why not booked ahead: a waiting visit can still be dropped, and taking its rides back out of the
 * middle of the cab's bookings made the drawn cab jump a storey (ORCA-1692).
 */
export function office3dStewardDue(
  traffic: Office3dTraffic,
  layout: Office3dLayout,
  now: number,
  pace: string | undefined
): void {
  // Why not before the last read: a frozen frame draws at a fixed early time.
  if (!traffic.steward || now < traffic.readAt) {
    return
  }
  while (traffic.stewardWaiting.length > 0 && office3dBusyUntil(traffic.steward, now) <= now) {
    const one = traffic.stewardWaiting.shift()!
    let start = now
    let giveBack = (): void => {}
    const plan = () => {
      const trial = office3dQueueTrial(traffic.queue)
      giveBack = trial.giveBack
      return office3dStewardRoundOf({
        layout,
        key: one.key,
        move: one.move,
        pace,
        start,
        cab: traffic.cab!,
        queued: trial.queued
      })
    }
    let trip = plan()
    // Why it waits: the lead talks by a neighbouring desk, on the spot the steward would take.
    for (let tries = 0; trip && tries < OFFICE3D_CLASH_TRIES; tries++) {
      const clash = office3dVisitClashEnd(trip.steps, traffic.lead?.steps ?? [])
      if (clash === null) {
        break
      }
      office3dCabUnbook(traffic.cab!, trip.steps)
      giveBack()
      start = clash
      trip = plan()
    }
    if (!trip) {
      continue
    }
    const kept = traffic.steward.steps
      .filter((s) => s.start < start)
      .map((s) => (s.start + s.dur > start ? { ...s, dur: start - s.start } : s))
    traffic.steward = { steps: [...kept, ...trip.steps], total: Infinity, cab: traffic.cab! }
  }
}

import type { DioramaBoatAway } from './team-diorama-boat-turns'
import type { DioramaLeadRound } from './team-diorama-lead-round'
import { dioramaStewardRoundOf } from './team-diorama-steward-round'
import type { Scene3dStewardVisit } from './team-scene3d-steward'

type TripArgs = Omit<Parameters<typeof dioramaStewardRoundOf>[0], 'key' | 'start'>
type Trip = NonNullable<ReturnType<typeof dioramaStewardRoundOf>>

// Why kept by visit: a trip already under way carries on as it was laid out, whatever the lead
// does next; laid out again, the steward jumped to where the new plan had it (ORCA-1692).
const laid = new WeakMap<Scene3dStewardVisit, Trip>()

/**
 * The steward's visits laid out in turn, each after the one before. Each visit gets its trip's
 * start, end and boat written back: the visits outlive the stage, the next read queues after the
 * trip's end, and the lead waits for the boat while the steward has it away.
 */
export function dioramaStewardTripsOf(
  visits: Scene3dStewardVisit[],
  args: TripArgs,
  now: number
): (Trip & { visit: Scene3dStewardVisit })[] {
  let ready = -Infinity
  return visits.flatMap((visit) => {
    // Why kept dropped: a later read must not lay it out late, under way from the start.
    if (visit.end !== undefined && visit.end <= visit.start) {
      return []
    }
    const kept = laid.get(visit)
    if (kept && kept.start <= now) {
      ready = kept.end
      return [{ visit, ...kept }]
    }
    const trip = dioramaStewardRoundOf({
      ...args,
      key: visit.key,
      start: Math.max(visit.start, ready)
    })
    if (!trip) {
      laid.delete(visit)
      visit.end = visit.start
      delete visit.boat
      return []
    }
    laid.set(visit, trip)
    const boat = trip.boat ? { ...trip.boat, start: trip.start } : undefined
    Object.assign(visit, { start: trip.start, end: trip.end, boat })
    ready = trip.end
    return [{ visit, ...trip }]
  })
}

/**
 * When the steward has a column's boat away on a trip already begun by `now`: the lead waits for
 * those. Why only begun: a trip not yet begun gives way to the lead, laid out after it each read,
 * so neither waits on a plan the other may still change (ORCA-1692).
 */
export const dioramaStewardBoatsAway = (
  visits: readonly Scene3dStewardVisit[],
  now: number
): DioramaBoatAway[] => visits.flatMap((v) => (v.boat && v.start <= now ? [v.boat] : []))

/** The steward's trips already begun by `now`, as laid out: the lead keeps a body off them. */
export const dioramaStewardRoundsAway = (
  visits: readonly Scene3dStewardVisit[],
  now: number
): DioramaLeadRound[] =>
  visits.flatMap((v) => {
    const kept = laid.get(v)
    return kept && kept.start <= now && kept.end > now ? [kept.round] : []
  })

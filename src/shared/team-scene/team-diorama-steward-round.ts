import {
  dioramaBoatAwayOf,
  dioramaBoatFreeAt,
  type DioramaBoatAway
} from './team-diorama-boat-turns'
import type { DioramaLayout, DioramaPoint } from './team-diorama-layout'
import {
  dioramaPaceOf,
  dioramaStandOf,
  type DioramaLeadRound,
  type DioramaPace
} from './team-diorama-lead-round'
import type { DioramaGrid } from './team-diorama-nav'
import type { DioramaRoadNet } from './team-diorama-roads'
import { dioramaLinesClash } from './team-diorama-lead-talks'
import { dioramaTalkSpotOf, dioramaTripOf } from './team-diorama-trip'

// Why its own trip: the owner saw the steward grow in beside a member on another island and shrink
// away; it walks, and rows the column's one boat, like the lead, at full size both ways (ORCA-1692).

/** Seconds it stands by the member with its raise or lower and its line. */
export const DIORAMA_STEWARD_TELL = 4
const JUMP = 1.6
const CLEAR_STEP = 1
const CLEAR_WAIT = 40

/**
 * One visit of the steward from its post: to a spot beside `key`, rowing the column's boat when the
 * member is on another island, its line there, and back to its post. It sets out at `start`, or
 * later, when the boat is home and the lead does not need it for the whole crossing and back. Null
 * when the member has no plot, or when the lead keeps the boat away for good. `boat` is when it has
 * the boat away; `end` when it is back at its post.
 */
export function dioramaStewardRoundOf(args: {
  layout: DioramaLayout
  roads: DioramaRoadNet
  water: DioramaGrid
  pace: DioramaPace
  post: DioramaPoint
  key: string
  start: number
  stands?: ReadonlyMap<string, DioramaPoint>
  /** When the lead has a column's boat away, so the steward waits for it. */
  leadAway?: readonly DioramaBoatAway[]
  /** Where the lead stands talking, so the two never take one spot. */
  leadSpots?: readonly DioramaPoint[]
  /** The lead's trip, laid out first: the steward keeps a body off it while either speaks. */
  lead?: DioramaLeadRound
}): {
  round: DioramaLeadRound
  start: number
  tell: { start: number; dur: number }
  end: number
  boat: DioramaBoatAway | null
} | null {
  const first = boatTripOf(args)
  // Why later: laid out after the lead's, a trip that passes it while either speaks waits (review F3).
  for (let delay = 0; args.lead && delay <= CLEAR_WAIT; delay += CLEAR_STEP) {
    const trip = delay === 0 ? first : boatTripOf({ ...args, start: args.start + delay })
    if (!trip || !dioramaLinesClash(args.lead, trip.round, trip.start, trip.end)) {
      return trip
    }
  }
  return first
}

function boatTripOf(args: Parameters<typeof dioramaStewardRoundOf>[0]) {
  const probe = stewardTripOf(args, args.start)
  if (!probe?.boat) {
    return probe
  }
  const { column, start, end } = probe.boat
  const free = dioramaBoatFreeAt(args.leadAway ?? [], column, start, end - start)
  return free === Infinity
    ? null
    : free > start
      ? stewardTripOf(args, args.start + free - start)
      : probe
}

function stewardTripOf(args: Parameters<typeof dioramaStewardRoundOf>[0], start: number) {
  const { layout, roads, water, post, key } = args
  const { speed, jump } = dioramaPaceOf(args.pace)
  const island = layout.islands.find((isl) => isl.plots.some((p) => p.key === key))
  const plot = island?.plots.find((p) => p.key === key)
  if (!island || !plot) {
    return null
  }
  const stand = args.stands?.get(key) ?? dioramaStandOf(plot)
  const spot = dioramaTalkSpotOf(roads, args.stands, stand, key, args.leadSpots)
  const plan = dioramaTripOf({ roads, water, speed, start })
  const home = island.home ? null : layout.homeDocks[island.column]
  const far = home && island.dock
  const go = (from: DioramaPoint, to: DioramaPoint, out: boolean) => {
    if (jump) {
      plan.push({ kind: 'jump', from, to, start: plan.now(), dur: JUMP })
      return
    }
    if (!home || !far) {
      plan.walk(from, to, true)
      return
    }
    // Why the lead's own landings: one boat, boarded from the pier's end where it lies moored.
    const [setOff, landAt] = out ? [home, far] : [far, home]
    plan.walk(from, setOff.end, true)
    plan.board(setOff.end, setOff.boat, true)
    plan.row(island.column, setOff.boat, landAt.boat)
    plan.board(landAt.end, landAt.boat, false)
    plan.walk(landAt.end, to, true)
  }
  go(post, spot, true)
  // Why unscaled by pace: a faster pace hurries the trip, never the reading (owner, ORCA-1692).
  const tell = { start: plan.now(), dur: DIORAMA_STEWARD_TELL }
  plan.push({ kind: 'hold', at: spot, face: stand, pose: 'talk', ...tell })
  go(spot, post, false)
  const end = plan.now()
  plan.push({ kind: 'hold', at: post, face: null, pose: 'idle', start: end, dur: Infinity })
  const round = { steps: plan.steps, total: Infinity }
  const boat = dioramaBoatAwayOf(round, layout)[0] ?? null
  return { round, start, tell, end, boat }
}

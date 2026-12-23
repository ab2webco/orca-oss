import type { DioramaDock, DioramaLayout, DioramaPoint } from './team-diorama-layout'
import {
  dioramaPaceOf,
  dioramaStandOf,
  type DioramaLeadRound,
  type DioramaPace
} from './team-diorama-lead-round'
import type { DioramaGrid } from './team-diorama-nav'
import type { DioramaRoadNet } from './team-diorama-roads'
import { dioramaTalkSpotOf, dioramaTripOf } from './team-diorama-trip'

// Why its own trip and boat: the owner saw the steward grow in beside a member on another island and
// shrink away; it walks and rows like the lead, at full size both ways (ORCA-1692).

/** Seconds it stands by the member with its raise or lower and its line. */
export const DIORAMA_STEWARD_TELL = 4
const JUMP = 1.6
/** Its boat lies this far out from the pier's line, and this far back from the end along it. */
const BESIDE = 0.8
const BACK = 1.2
const HOME_BESIDE = -2.4
const HOME_BACK = -1.6

/** A row of the lead's: the steward waits on the dock while the lead's boat is out on that column. */
export type DioramaRowWindow = { column: number; start: number; dur: number }

/**
 * Its own mooring at `dock`: alongside the pier a boat's length back from its end, on the side
 * facing `other`, the column's far dock. The lead's boat lies off the end and rows away from the
 * shore, so it never passes the steward's, and the steward steps down from the pier beside it.
 */
export function dioramaStewardMooringOf(
  dock: DioramaDock,
  other: DioramaPoint,
  beside = BESIDE,
  back = BACK
): DioramaDock {
  const [dx, dz] = [dock.boat[0] - dock.end[0], dock.boat[1] - dock.end[1]]
  const len = Math.hypot(dx, dz) || 1
  const [ux, uz] = [dx / len, dz / len]
  const toward = -uz * (other[0] - dock.boat[0]) + ux * (other[1] - dock.boat[1]) > 0 ? 1 : -1
  const end: DioramaPoint = [dock.end[0] - ux * back, dock.end[1] - uz * back]
  return { end, boat: [end[0] - toward * uz * beside, end[1] + toward * ux * beside] }
}

/**
 * Its mooring at the lead's island, where the lead's boat lies off the pier's end: a hull's width
 * clear of the pier and abreast of the lead's boat, not through either (owner's Figures clip,
 * ORCA-1692). The far island has no moored boat, so its mooring stays close in.
 */
export const dioramaStewardHomeMooringOf = (
  dock: DioramaDock,
  other: DioramaPoint
): DioramaDock => ({
  // Why it boards from the pier's end: its berth lies out in the water, past the planks.
  end: dock.end,
  boat: dioramaStewardMooringOf(dock, other, HOME_BESIDE, HOME_BACK).boat
})

/**
 * One visit of the steward from its post at `start`: to a spot beside `key`, rowing its own boat
 * when the member is on another island, its line there, and back to its post. Null when the member
 * has no plot. `tell` is when it speaks; `end` when it is back at its post.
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
  /** The lead's rows, so its boat and the steward's are never out on one column at once. */
  leadRows?: readonly DioramaRowWindow[]
  /** Where the lead stands talking, so the two never take one spot. */
  leadSpots?: readonly DioramaPoint[]
}): { round: DioramaLeadRound; tell: { start: number; dur: number }; end: number } | null {
  const { layout, roads, water, post, key } = args
  const { speed, jump } = dioramaPaceOf(args.pace)
  const island = layout.islands.find((isl) => isl.plots.some((p) => p.key === key))
  const plot = island?.plots.find((p) => p.key === key)
  if (!island || !plot) {
    return null
  }
  const stand = args.stands?.get(key) ?? dioramaStandOf(plot)
  const spot = dioramaTalkSpotOf(roads, args.stands, stand, key, args.leadSpots)
  const plan = dioramaTripOf({ roads, water, speed, start: args.start })
  const home = island.home ? null : layout.homeDocks[island.column]
  const away = home && island.dock
  const mine = away ? dioramaStewardHomeMooringOf(home, island.dock!.boat) : null
  const theirs = away ? dioramaStewardMooringOf(island.dock!, home.boat) : null
  // Waits on the pier, standing, until the lead's boat is not out on this column for its whole row.
  const waitToRow = (at: DioramaPoint, from: DioramaPoint, to: DioramaPoint) => {
    const dur = plan.rowOf(from, to).dur + 2
    const rows = (args.leadRows ?? []).filter((r) => r.column === island.column)
    let t = plan.now()
    for (let moved = true; moved; ) {
      moved = false
      for (const r of rows) {
        if (t < r.start + r.dur && r.start < t + dur) {
          t = r.start + r.dur
          moved = true
        }
      }
    }
    if (t > plan.now()) {
      plan.push({
        kind: 'hold',
        at,
        face: null,
        pose: 'idle',
        start: plan.now(),
        dur: t - plan.now()
      })
    }
  }
  const go = (from: DioramaPoint, to: DioramaPoint, out: boolean) => {
    if (jump) {
      plan.push({ kind: 'jump', from, to, start: plan.now(), dur: JUMP })
      return
    }
    if (!mine || !theirs) {
      plan.walk(from, to, true)
      return
    }
    const [setOff, landAt] = out ? [mine, theirs] : [theirs, mine]
    plan.walk(from, setOff.end, true)
    waitToRow(setOff.end, setOff.boat, landAt.boat)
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
  return { round: { steps: plan.steps, total: Infinity }, tell, end }
}

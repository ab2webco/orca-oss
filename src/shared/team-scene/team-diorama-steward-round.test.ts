import { describe, expect, it } from 'vitest'
import { teamDioramaLayoutOf, type DioramaMachine } from './team-diorama-layout'
import { dioramaBoatAt, dioramaLeadAt } from './team-diorama-lead-at'
import {
  dioramaLeadRoundOf,
  type DioramaLeadRound,
  type DioramaPace
} from './team-diorama-lead-round'
import { dioramaWaterGrid } from './team-diorama-nav'
import { dioramaRoadNet } from './team-diorama-roads'
import {
  DIORAMA_STEWARD_TELL,
  dioramaStewardMooringOf,
  dioramaStewardHomeMooringOf,
  dioramaStewardRoundOf,
  type DioramaRowWindow
} from './team-diorama-steward-round'

const machine = (key: string, over: Partial<DioramaMachine> = {}): DioramaMachine => ({
  key,
  name: key,
  home: false,
  reachable: true,
  members: [],
  cap: 2,
  taken: 0,
  ...over
})
const layout = teamDioramaLayoutOf([
  machine('', { home: true, members: ['a', 'b'], cap: null }),
  machine('m2', { members: ['x', 'y'] })
])
const roads = dioramaRoadNet(layout)
const water = dioramaWaterGrid(layout)
const post: [number, number] = [layout.homeDocks[0]!.end[0] - 3, layout.homeDocks[0]!.end[1] - 3]
const leadTo = (to: string, start = 10) =>
  dioramaLeadRoundOf({ layout, roads, water, pace: 'normal', trip: { from: null, to, start } })
const rowsOf = (round: DioramaLeadRound): DioramaRowWindow[] =>
  round.steps.flatMap((s) =>
    s.kind === 'row' ? [{ column: s.column, start: s.start, dur: s.dur }] : []
  )
const visit = (key: string, start = 10, leadRows: DioramaRowWindow[] = []) =>
  dioramaStewardRoundOf({ layout, roads, water, pace: 'normal', post, key, start, leadRows })!

describe("the steward's trips in Figures (ORCA-1692)", () => {
  it('walks to a member on its own island and back, at full size, with no boat', () => {
    const trip = visit('a')
    expect(trip.round.steps.some((s) => s.kind === 'row' || s.kind === 'board')).toBe(false)
    expect(trip.tell.dur).toBeGreaterThanOrEqual(DIORAMA_STEWARD_TELL)
    for (let t = 10; t < trip.end; t += 0.1) {
      expect(dioramaLeadAt(trip.round, t).blink).toBe(1)
    }
    expect(dioramaLeadAt(trip.round, trip.end + 1).at).toEqual(post)
  })

  it('walks to its own boat, rows to the island, steps off, and comes back the same way', () => {
    const trip = visit('x')
    const kinds = trip.round.steps.map((s) => s.kind)
    expect(kinds.filter((k) => k === 'row')).toHaveLength(2)
    expect(kinds.filter((k) => k === 'board')).toHaveLength(8)
    // No pop-in: each step starts where the last one left it, and it never shrinks.
    let last = dioramaLeadAt(trip.round, 10).at
    expect(last).toEqual(post)
    for (let t = 10; t < trip.end; t += 0.02) {
      const at = dioramaLeadAt(trip.round, t)
      expect(Math.hypot(at.at[0] - last[0], at.at[1] - last[1]), `${t}`).toBeLessThan(0.2)
      expect(at.blink).toBe(1)
      last = at.at
    }
  })

  it("moors its own boat beside the lead's, never on it", () => {
    const island = layout.islands.find((i) => !i.home)!
    const home = layout.homeDocks[island.column]!
    for (const [dock, other] of [
      [home, island.dock!.boat],
      [island.dock!, home.boat]
    ] as const) {
      const mine = dioramaStewardMooringOf(dock, other)
      expect(Math.hypot(mine.boat[0] - dock.boat[0], mine.boat[1] - dock.boat[1])).toBeGreaterThan(
        1
      )
    }
  })

  it("leaves the lead's own trip as it was, and never has both boats out on one column", () => {
    const lead = leadTo('y', 10)
    const before = JSON.stringify(lead)
    const trip = visit('x', 10, rowsOf(lead))
    expect(JSON.stringify(leadTo('y', 10))).toBe(before)
    const column = layout.islands.find((i) => !i.home)!.column
    const leadHome = layout.homeDocks[column]!.boat
    const island = layout.islands.find((i) => !i.home)!
    const mineHome = dioramaStewardHomeMooringOf(layout.homeDocks[column]!, island.dock!.boat).boat
    let closest = Infinity
    for (let t = 0; t < trip.end + 5; t += 0.05) {
      const a = dioramaBoatAt(lead, column, leadHome, t)
      const b = dioramaBoatAt(trip.round, column, mineHome, t)
      expect(a.moving && b.moving, `${t}`).toBe(false)
      closest = Math.min(closest, Math.hypot(a.at[0] - b.at[0], a.at[1] - b.at[1]))
    }
    // Hulls are 0.86 wide: centres more than 1.1 apart side by side never touch.
    expect(closest).toBeGreaterThan(1.1)
  })

  it('holds its line at full length at every pace, as the lead does (ORCA-1692)', () => {
    for (const pace of ['normal', 'fast', 'direct'] as DioramaPace[]) {
      const trip = dioramaStewardRoundOf({
        layout,
        roads,
        water,
        pace,
        post,
        key: 'x',
        start: 10,
        leadRows: []
      })!
      expect(trip.tell.dur, pace).toBe(DIORAMA_STEWARD_TELL)
    }
  })

  it("rows from a berth of its own at the lead's island: never through the lead's moored boat or the pier", () => {
    const trip = visit('x')
    const island = layout.islands.find((i) => !i.home)!
    const column = island.column
    const dock = layout.homeDocks[column]!
    const leadBoat = dock.boat
    const mineHome = dioramaStewardHomeMooringOf(dock, island.dock!.boat).boat
    // The home pier as drawn: 1 wide, from the shore at z 8.3, 1.8 long; a hull 1.38 wide, 2.7 long.
    const pier = { x0: dock.end[0] - 0.5, x1: dock.end[0] + 0.5, z0: 8.3, z1: 10.1 }
    const HULL = 1.38
    let rowed = false
    for (let t = 10; t < trip.end + 2; t += 0.05) {
      const b = dioramaBoatAt(trip.round, column, mineHome, t)
      rowed ||= b.moving
      expect(Math.hypot(b.at[0] - leadBoat[0], b.at[1] - leadBoat[1]), `${t}`).toBeGreaterThan(HULL)
      const [hx, hz] = b.heading
        ? [b.heading[0] / Math.hypot(...b.heading), b.heading[1] / Math.hypot(...b.heading)]
        : [0, 1]
      for (const along of [-1.36, 0, 1.36, 1.8]) {
        for (const across of [-HULL / 2, 0, HULL / 2]) {
          const x = b.at[0] + hx * along - hz * across
          const z = b.at[1] + hz * along + hx * across
          const inPier = x > pier.x0 && x < pier.x1 && z > pier.z0 && z < pier.z1
          expect(inPier, `hull in the pier at ${t.toFixed(2)}`).toBe(false)
        }
      }
    }
    expect(rowed).toBe(true)
  })
})

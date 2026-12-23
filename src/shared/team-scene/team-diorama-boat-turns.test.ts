import { describe, expect, it } from 'vitest'
import {
  dioramaBoatAwayOf,
  dioramaBoatRowsOf,
  type DioramaBoatAway
} from './team-diorama-boat-turns'
import { dioramaAttendCueOf, type DioramaCue } from './team-diorama-cues'
import { teamDioramaLayoutOf, type DioramaMachine, type DioramaPoint } from './team-diorama-layout'
import { dioramaBoatAt, dioramaLeadAt } from './team-diorama-lead-at'
import {
  dioramaLeadRoundOf,
  type DioramaLeadRound,
  type DioramaLeadTrip
} from './team-diorama-lead-round'
import { dioramaWaterGrid } from './team-diorama-nav'
import { dioramaRoadNet } from './team-diorama-roads'
import { dioramaStewardRoundOf } from './team-diorama-steward-round'
import type { TeamSceneInput } from './team-scene-types'

// ORCA-1692 review A2: the steward's second hull lay across the lead's and rowed through it. Each
// column now has one boat; the steward boards it as the lead does, and the two take turns.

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
const island = layout.islands.find((i) => !i.home)!
const column = island.column
const home = layout.homeDocks[column]!
const far = island.dock!
const post: DioramaPoint = [home.end[0] - 3, home.end[1] - 3]

// The planks as drawn: 1 wide; at home from the shore at z 8.3 out 1.8, at the far island from
// 1.4 inland of its end out 1.7. The hull: 1.38 wide, 2.72 long, its bow to 1.8 ahead.
const piers = [
  { x: home.end[0], z0: 8.3, z1: 10.1 },
  { x: far.end[0], z0: far.end[1] - 0.3, z1: far.end[1] + 1.4 }
]
const onPier = ([x, z]: DioramaPoint) =>
  piers.some((p) => Math.abs(x - p.x) <= 0.5 + 1e-6 && z >= p.z0 - 1e-6 && z <= p.z1 + 1e-6)
const inHull = ([x, z]: DioramaPoint, boat: ReturnType<typeof dioramaBoatAt>) => {
  const [hx, hz] = boat.heading ?? [0, 1]
  const n = Math.hypot(hx, hz) || 1
  const [dx, dz] = [x - boat.at[0], z - boat.at[1]]
  const along = (dx * hx + dz * hz) / n
  const across = (-dx * hz + dz * hx) / n
  return along >= -1.36 && along <= 1.8 && Math.abs(across) <= 0.69
}

/** The column's one boat and everyone who boards or rows it, every 50 ms; what broke, as sentences. */
function boatRules(rounds: Record<string, DioramaLeadRound>, from: number, to: number): string[] {
  const out: string[] = []
  const { lead = { steps: [], total: Infinity }, ...stewards } = rounds
  const boats = dioramaBoatRowsOf(lead, Object.values(stewards))
  const rows = boats.steps
  for (let i = 1; i < rows.length; i++) {
    const [a, b] = [rows[i - 1]!, rows[i]!]
    if (a.kind === 'row' && b.kind === 'row' && b.start < a.start + a.dur && a.dur > 0) {
      out.push(`two rows at once from ${b.start.toFixed(2)}: a second boat`)
    }
  }
  let was = dioramaBoatAt(boats, column, home.boat, from).at
  for (let t = from; t < to; t += 0.05) {
    const boat = dioramaBoatAt(boats, column, home.boat, t)
    if (Math.hypot(boat.at[0] - was[0], boat.at[1] - was[1]) > 0.3) {
      out.push(`the boat jumps at ${t.toFixed(2)}: rowed from where it was not`)
    }
    was = boat.at
    const aboard: string[] = []
    for (const [who, round] of Object.entries(rounds)) {
      const at = dioramaLeadAt(round, t)
      const step = round.steps.find((s) => t >= s.start && t < s.start + s.dur)
      if (at.aboard > 0) {
        aboard.push(who)
      }
      if (at.column !== null && Math.hypot(at.at[0] - boat.at[0], at.at[1] - boat.at[1]) > 0.05) {
        out.push(`${who} rows without the boat at ${t.toFixed(2)}`)
      }
      if (step?.kind === 'board' && !onPier(at.at) && !inHull(at.at, boat)) {
        out.push(`${who} steps on the water at ${t.toFixed(2)}`)
      }
    }
    if (aboard.length > 1) {
      out.push(`${aboard.join(' and ')} both in the boat at ${t.toFixed(2)}`)
    }
  }
  return [...new Set(out)].slice(0, 5)
}

const lead = (trip: DioramaLeadTrip, boatAway: DioramaBoatAway[] = []) =>
  dioramaLeadRoundOf({ layout, roads, water, pace: 'normal', trip, boatAway })
const steward = (key: string, start: number, leadAway: DioramaBoatAway[] = []) =>
  dioramaStewardRoundOf({ layout, roads, water, pace: 'normal', post, key, start, leadAway })
/** The lead to `key` at `start`, and back to the gate at `back`. */
const leadThereAndBack = (key: string, start: number, back: number, away: DioramaBoatAway[] = []) =>
  lead({ from: key, to: null, start: back, before: { from: null, to: key, start } }, away)

describe('the Figures boat the lead and the steward share (ORCA-1692)', () => {
  it("the steward's crossing and return: one boat, boarded from the pier, never on the water", () => {
    const trip = steward('x', 10)!
    expect(trip.round.steps.filter((s) => s.kind === 'row')).toHaveLength(2)
    expect(boatRules({ steward: trip.round }, 0, trip.end + 5)).toEqual([])
  })

  it('the lead out first: the steward waits until the lead has brought the boat back', () => {
    const first = leadThereAndBack('y', 10, 40)
    const trip = steward('x', 10, dioramaBoatAwayOf(first, layout))!
    expect(trip.start).toBeGreaterThan(40)
    expect(boatRules({ lead: first, steward: trip.round }, 0, trip.end + 5)).toEqual([])
  })

  it('the steward out first: the lead waits on the pier until the steward has brought it back', () => {
    const trip = steward('x', 10)!
    const away = [{ ...trip.boat!, start: trip.start }]
    const second = leadThereAndBack('y', 10, 80, away)
    const boards = second.steps.find((s) => s.kind === 'board')!
    expect(boards.start).toBeGreaterThanOrEqual(trip.boat!.end)
    expect(boatRules({ lead: second, steward: trip.round }, 0, 160)).toEqual([])
  })

  // Review F1: the cue took the lead as arrived while it still waited, and the next trip set off
  // from the far member, so the lead and the boat jumped across the water.
  it('a new asker while the lead waits on the pier for the boat: the lead stays where it is', () => {
    const asking = (key: string): TeamSceneInput => ({
      lead: { key: 'lead', name: 'Lead', characterKey: null, activity: 'working' },
      advisor: null,
      members: ['a', 'b', 'x', 'y'].map((k) => ({
        key: k,
        name: k,
        characterKey: null,
        activity: k === key ? 'needsYou' : 'working',
        reportId: null,
        mergedPr: null,
        site: { stage: 1, broken: false }
      }))
    })
    const trip = steward('x', 10)!
    const away = [{ ...trip.boat!, start: trip.start }]
    const tripOf = (cue: DioramaCue): DioramaLeadTrip => ({
      from: cue.from || null,
      to: cue.key || null,
      start: cue.start,
      before: cue.before
        ? { from: cue.before.from || null, to: cue.before.key || null, start: cue.before.start }
        : undefined
    })
    const first = dioramaAttendCueOf(undefined, asking('y'), layout, 11, 'normal', away)!
    const there = lead(tripOf(first), away)
    const waits = there.steps.find((s) => s.kind === 'hold' && s.start > 11 && s.pose === 'idle')!
    // A read while it waits, after it would have arrived had the boat been at the pier.
    const unhindered = lead(tripOf(first)).steps.at(-1)!.start
    const now = Math.max(unhindered, waits.start) + 0.5
    expect(now).toBeLessThan(waits.start + waits.dur)
    const next = dioramaAttendCueOf(first, asking('a'), layout, now, 'normal', away)!
    const after = lead(tripOf(next), away)
    for (const t of [now, now + 0.5, waits.start + waits.dur]) {
      const [was, is] = [dioramaLeadAt(there, t).at, dioramaLeadAt(after, t).at]
      expect(Math.hypot(is[0] - was[0], is[1] - was[1]), `at ${t.toFixed(2)}`).toBeLessThan(1e-6)
    }
    expect(boatRules({ lead: after, steward: trip.round }, 0, 200)).toEqual([])
  })

  it('the lead staying over there with the boat: the steward does not row without it', () => {
    const stays = lead({ from: null, to: 'y', start: 10 })
    expect(steward('x', 10, dioramaBoatAwayOf(stays, layout))).toBeNull()
    expect(steward('a', 10, dioramaBoatAwayOf(stays, layout))).not.toBeNull()
  })
})

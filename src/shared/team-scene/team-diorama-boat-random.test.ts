import { describe, expect, it } from 'vitest'
import { dioramaBoatAwayOf, dioramaBoatRowsOf } from './team-diorama-boat-turns'
import { dioramaAttendCueOf, dioramaCueTripOf, type DioramaCue } from './team-diorama-cues'
import { teamDioramaLayoutOf, type DioramaMachine } from './team-diorama-layout'
import { dioramaBoatAt, dioramaLeadAt } from './team-diorama-lead-at'
import {
  dioramaLeadRoundOf,
  type DioramaLeadRound,
  type DioramaLeadTrip,
  type DioramaPace
} from './team-diorama-lead-round'
import { DIORAMA_LEAD_LINE } from './team-diorama-lead-talks'
import { dioramaWaterGrid } from './team-diorama-nav'
import { DIORAMA_BODY_CLEAR, dioramaRoadNet } from './team-diorama-roads'
import {
  dioramaStewardBoatsAway,
  dioramaStewardRoundsAway,
  dioramaStewardTripsOf
} from './team-diorama-steward-trips'
import type { Scene3dStewardVisit } from './team-scene3d-steward'
import type { TeamSceneInput } from './team-scene-types'

// ORCA-1692 review: seeded short runs of the lead sent to members and back and steward moves, at
// every pace, checking each column's one boat as each read lays the two out.

const random = (seed: number) => () => {
  seed = (seed + 0x6d2b79f5) | 0
  let x = Math.imul(seed ^ (seed >>> 15), 1 | seed)
  x = (x + Math.imul(x ^ (x >>> 7), 61 | x)) ^ x
  return ((x ^ (x >>> 14)) >>> 0) / 4294967296
}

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
  machine('m2', { members: ['x', 'y'] }),
  machine('m3', { members: ['p', 'q'] })
])
const roads = dioramaRoadNet(layout)
const water = dioramaWaterGrid(layout)
const KEYS = ['a', 'b', 'x', 'y', 'p', 'q']
const PACES: DioramaPace[] = ['normal', 'fast', 'direct']
const post: [number, number] = [-3.6, 4.6]

// The planks as drawn (1 wide) and the hull (1.38 wide, 2.72 long, its bow to 1.8 ahead).
const piers = Object.values(layout.homeDocks)
  .map((d) => ({ x: d.end[0], z0: 8.3, z1: 10.1 }))
  .concat(
    layout.islands.flatMap((i) =>
      i.dock ? [{ x: i.dock.end[0], z0: i.dock.end[1] - 0.3, z1: i.dock.end[1] + 1.4 }] : []
    )
  )
const onPier = ([x, z]: readonly number[]) =>
  piers.some((p) => Math.abs(x! - p.x) <= 0.5 + 1e-6 && z! >= p.z0 - 1e-6 && z! <= p.z1 + 1e-6)
const inHull = ([x, z]: readonly number[], boat: ReturnType<typeof dioramaBoatAt>) => {
  const [hx, hz] = boat.heading ?? [0, 1]
  const n = Math.hypot(hx, hz) || 1
  const [dx, dz] = [x! - boat.at[0], z! - boat.at[1]]
  const along = (dx * hx + dz * hz) / n
  return along >= -1.36 && along <= 1.8 && Math.abs((-dx * hz + dz * hx) / n) <= 0.69
}

/** Each column's one boat in [from, to), every 50 ms; what broke, as sentences. */
function boatRules(rounds: Record<string, DioramaLeadRound>, from: number, to: number): string[] {
  const out: string[] = []
  const { lead, ...stewards } = rounds
  const boats = dioramaBoatRowsOf(lead!, Object.values(stewards))
  for (const [key, dock] of Object.entries(layout.homeDocks)) {
    const column = Number(key)
    let was = dioramaBoatAt(boats, column, dock.boat, from).at
    for (let t = from; t < to; t += 0.1) {
      const boat = dioramaBoatAt(boats, column, dock.boat, t)
      if (Math.hypot(boat.at[0] - was[0], boat.at[1] - was[1]) > 1) {
        out.push(`column ${column}'s boat jumps: rowed from where it was not`)
      }
      was = boat.at
      const aboard: string[] = []
      for (const [who, round] of Object.entries(rounds)) {
        const at = dioramaLeadAt(round, t)
        const step = round.steps.find((s) => t >= s.start && t < s.start + s.dur)
        const here = step?.kind === 'row' ? step.column === column : step?.kind === 'board'
        if (!here || !step) {
          continue
        }
        const near = Math.hypot(at.at[0] - boat.at[0], at.at[1] - boat.at[1]) < 2.5
        if (step.kind === 'board' && !near) {
          continue
        }
        aboard.push(who)
        if (
          step.kind === 'row' &&
          Math.hypot(at.at[0] - boat.at[0], at.at[1] - boat.at[1]) > 0.05
        ) {
          out.push(`${who} rows without column ${column}'s boat`)
        }
        if (step.kind === 'board' && !onPier(at.at) && !inHull(at.at, boat)) {
          out.push(`${who} steps on the water by column ${column}'s boat`)
        }
      }
      if (aboard.length > 1) {
        out.push(`${aboard.join(' and ')} both in column ${column}'s boat`)
      }
    }
  }
  return out
}

/** Saying its line: the steward's tell, or the lead's first seconds by the member it reached. */
const talking = (round: DioramaLeadRound, t: number) =>
  round.steps.some(
    (s) =>
      s.kind === 'hold' &&
      s.pose === 'talk' &&
      t >= s.start &&
      t < s.start + Math.min(s.dur, DIORAMA_LEAD_LINE)
  )

/** Review F3: the lead and the steward a body apart while either says its line, every 50 ms. */
function apartRules(rounds: Record<string, DioramaLeadRound>, from: number, to: number): string[] {
  const { lead, ...stewards } = rounds
  for (const steward of Object.values(stewards)) {
    for (let t = from; t < to; t += 0.05) {
      if (!talking(lead!, t) && !talking(steward, t)) {
        continue
      }
      const [l, s] = [dioramaLeadAt(lead!, t).at, dioramaLeadAt(steward, t).at]
      const gap = Math.hypot(l[0] - s[0], l[1] - s[1])
      if (gap < DIORAMA_BODY_CLEAR - 1e-6) {
        return [`the lead and the steward ${gap.toFixed(2)} apart at ${t.toFixed(2)}`]
      }
    }
  }
  return []
}

const inputOf = (asker: string | null): TeamSceneInput => ({
  lead: { key: 'lead', name: 'Lead', characterKey: null, activity: 'working' },
  advisor: null,
  members: KEYS.map((key) => ({
    key,
    name: key,
    characterKey: null,
    activity: key === asker ? 'needsYou' : 'working',
    reportId: null,
    mergedPr: null,
    site: { stage: 1, broken: false }
  }))
})

/** One short run as the stage reads it; the first rule it broke, with when. */
function run(seed: number): string[] {
  const rand = random(seed)
  const pace = PACES[Math.floor(rand() * PACES.length)]!
  const visits: Scene3dStewardVisit[] = []
  let trip: DioramaLeadTrip = { from: null, to: null, start: 0 }
  let attend: DioramaCue | undefined
  let asker: string | null = null
  let now = 0
  let rounds: Record<string, DioramaLeadRound> = {}
  let spans: { start: number; end: number; round: DioramaLeadRound }[] = []
  /** Where the steward is drawn at `t`: at its post between trips. */
  const drawn = (t: number) => {
    const s = spans.find((x) => t >= x.start && t < x.end)
    return (s ? dioramaLeadAt(s.round, t).at : post).map((v) => v.toFixed(3)).join()
  }
  const read = () => {
    const boatAway = dioramaStewardBoatsAway(visits, now)
    const lead = dioramaLeadRoundOf({ layout, roads, water, pace, trip, boatAway })
    const end = lead.steps.at(-1)
    const trips = dioramaStewardTripsOf(
      visits,
      {
        layout,
        roads,
        water,
        pace,
        post,
        leadAway: dioramaBoatAwayOf(lead, layout),
        leadSpots: end?.kind === 'hold' ? [end.at] : [],
        lead
      },
      now
    )
    rounds = { lead, ...Object.fromEntries(trips.map((t, i) => [`steward ${i}`, t.round])) }
    spans = trips.map((t) => ({ start: t.start, end: t.end, round: t.round }))
  }
  read()
  for (let i = 0; i < 8; i++) {
    const next = now + 1 + rand() * 25
    const broke = [...boatRules(rounds, now, next), ...apartRules(rounds, now, next)]
    if (broke.length > 0) {
      return [`seed ${seed} (${pace}) by ${next.toFixed(2)}: ${broke[0]}`]
    }
    now = next
    if (rand() < 0.5) {
      asker = rand() < 0.3 ? null : KEYS[Math.floor(rand() * KEYS.length)]!
      const away = dioramaStewardBoatsAway(visits, now)
      const stewards = dioramaStewardRoundsAway(visits, now)
      attend =
        dioramaAttendCueOf(attend, inputOf(asker), layout, now, pace, away, stewards) ?? undefined
      trip = attend ? dioramaCueTripOf({ ...attend, from: attend.from ?? '' }) : trip
    } else {
      const key = KEYS[Math.floor(rand() * KEYS.length)]!
      const ready = Math.max(now, ...visits.map((v) => v.end ?? v.start))
      visits.push({
        key,
        move: { at: now, lift: 'raise', to: 'Opus', moment: 'editing' },
        start: ready
      })
    }
    const before = [now - 1, now - 0.5, now].map(drawn)
    const leadWas = dioramaLeadAt(rounds.lead!, now).at
    read()
    const leadIs = dioramaLeadAt(rounds.lead!, now).at
    // Why every step: standing, waiting at the pier or walking, a read never moves the lead (F1).
    if (Math.hypot(leadIs[0] - leadWas[0], leadIs[1] - leadWas[1]) > 1e-6) {
      const at = (p: readonly number[]) => p.map((v) => v.toFixed(3)).join()
      return [
        `seed ${seed} (${pace}) at ${now.toFixed(2)}: lead at ${at(leadWas)}, then ${at(leadIs)}`
      ]
    }
    const after = [now - 1, now - 0.5, now].map(drawn)
    const i = before.findIndex((b, j) => b !== after[j])
    if (i !== -1) {
      return [
        `seed ${seed} (${pace}) at ${now.toFixed(2)}: steward drawn at ${before[i]}, then ${after[i]}`
      ]
    }
  }
  const broke = [...boatRules(rounds, now, now + 200), ...apartRules(rounds, now, now + 200)]
  return broke.length > 0 ? [`seed ${seed} (${pace}) after: ${broke[0]}`] : []
}

describe('the Figures boats over random short runs', () => {
  it('one boat per column, rowed only by whoever is in it, boarded from the pier, one at a time', () => {
    const found = Array.from({ length: 120 }, (_, seed) => run(seed + 1)).flat()
    expect(found.slice(0, 20)).toEqual([])
  })
})

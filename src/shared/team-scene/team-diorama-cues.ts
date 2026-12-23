import { dioramaBoatsJoined, type DioramaBoatAway } from './team-diorama-boat-turns'
import {
  dioramaLeadRoundOf,
  type DioramaLeadTrip,
  type DioramaPace,
  type DioramaLeadRound
} from './team-diorama-lead-round'
import type { DioramaIsland, DioramaLayout, DioramaPoint } from './team-diorama-layout'
import { dioramaTripTakenOf } from './team-diorama-lead-talks'
import { dioramaWaterGrid } from './team-diorama-nav'
import { dioramaRoadNet } from './team-diorama-roads'
import type { TeamSceneEvent, TeamSceneInput, TeamSceneVerdictTone } from './team-scene-types'

// Why cues outlive a read: the diorama is rebuilt on every read of the team, so a moment that
// just happened is kept by its start time and replayed by the next build until it ends (ORCA-1296).

/**
 * What the diorama plays for a moment of the team:
 * `arrive` a dust puff at the keep's gate and a walk to the plot; `confetti` over a merged build;
 * `flash` a ring of light at a member; `bird` the advisor's messenger bird flying from its tower;
 * `talk` the advisor lowering its spyglass to speak; `rise` a newly connected machine's island
 * coming up out of the sea and building its dock; `attend` the lead setting out to the member who
 * asks (`key`, empty for home) from where it stood (`from`), held until the next one.
 */
/** An `attend` cue's earlier trip, and the one before it while its timing hangs on that one. */
export type DioramaCueTrip = {
  from: string
  key: string
  start: number
  stewards?: readonly DioramaLeadRound[]
  boats?: readonly DioramaBoatAway[]
  stands?: ReadonlyMap<string, DioramaPoint>
  before?: DioramaCueTrip
  planned?: number
  fromTaken?: readonly DioramaPoint[]
}

/** The lead's trip an `attend` cue plays, with each trip before it. */
export const dioramaCueTripOf = (c: DioramaCueTrip): DioramaLeadTrip => ({
  from: c.from || null,
  to: c.key || null,
  start: c.start,
  ...(c.stewards ? { stewards: c.stewards } : {}),
  ...(c.boats?.length ? { boats: c.boats } : {}),
  ...(c.stands ? { stands: c.stands } : {}),
  ...(c.before ? { before: dioramaCueTripOf(c.before) } : {}),
  ...(c.planned === undefined ? {} : { planned: c.planned }),
  ...(c.fromTaken?.length ? { fromTaken: c.fromTaken } : {})
})

export type DioramaCue = {
  kind: 'arrive' | 'confetti' | 'flash' | 'bird' | 'talk' | 'rise' | 'attend'
  /** The member's pane key, `lead`, `advisor`, or an island's machine key for `rise`. */
  key: string
  tone: TeamSceneVerdictTone
  start: number
  until: number
  /** `attend` only: the member the lead walks from, empty for the gate. */
  from?: string
  /** `attend` only: the trip still under way when this one was planned, which the lead finishes first. */
  before?: DioramaCueTrip
  /** `attend` only, with `before`: the read it was planned at; the lead sets out no earlier. */
  planned?: number
  /** `attend` only: the steward's lines under way when it was planned, which the lead keeps off. */
  stewards?: readonly DioramaLeadRound[]
  /** `attend` only: the steward's boats away when it was planned, which the lead waits for. */
  boats?: readonly DioramaBoatAway[]
  /** `attend` only: where members stood when it was planned, so a later state re-times nothing. */
  stands?: ReadonlyMap<string, DioramaPoint>
  /** `attend` only, without `before`: the tell spots its last stop was kept clear of. */
  fromTaken?: readonly DioramaPoint[]
}

const LENGTH: Record<DioramaCue['kind'], number> = {
  arrive: 9,
  confetti: 4.5,
  flash: 2.4,
  bird: 3.2,
  talk: 4,
  rise: 4.5,
  attend: Infinity
}

const cue = (
  kind: DioramaCue['kind'],
  key: string,
  tone: TeamSceneVerdictTone,
  now: number
): DioramaCue => ({ kind, key, tone, start: now, until: now + LENGTH[kind] })

/** The cues the moments between two reads start at `now` (seconds). */
export function dioramaCuesOf(events: readonly TeamSceneEvent[], now: number): DioramaCue[] {
  const out: DioramaCue[] = []
  for (const e of events) {
    if (e.kind === 'join') {
      out.push(cue('arrive', e.key, 'note', now))
    } else if (e.kind === 'merge') {
      out.push(cue('confetti', e.key, 'allow', now))
    } else if (e.kind === 'ciGreen' || e.kind === 'finish') {
      out.push(cue('flash', e.key, 'allow', now))
    } else if (e.kind === 'handoff') {
      out.push(cue('flash', e.key, 'note', now))
    } else if (e.kind === 'stewarded') {
      out.push(cue('flash', e.key, e.move.lift === 'raise' ? 'ask' : 'note', now))
    } else if (e.kind === 'judged') {
      out.push(cue('talk', 'advisor', e.tone, now), cue('bird', e.key, e.tone, now + 0.8))
    } else if (e.kind === 'advisorSpoke') {
      out.push(cue('talk', 'advisor', 'note', now))
    }
  }
  return out
}

const RISEN = 2.8

/**
 * A machine connected since the last read: its island rises, and its members step out once it
 * stands. The first read has nothing to compare, so opening the panel raises nothing.
 */
export function dioramaIslandCuesOf(
  before: readonly string[] | null,
  islands: readonly DioramaIsland[],
  now: number
): DioramaCue[] {
  if (!before) {
    return []
  }
  const known = new Set(before)
  const out: DioramaCue[] = []
  for (const island of islands) {
    if (island.home || known.has(island.key)) {
      continue
    }
    out.push(cue('rise', island.key, 'note', now))
    for (const plot of island.plots) {
      if (plot.key) {
        out.push(cue('arrive', plot.key, 'note', now + RISEN))
      }
    }
  }
  return out
}

/** Keeps the cues still playing at `now`, plus the new ones, one per kind and key. */
export function dioramaCuesLive(
  kept: readonly DioramaCue[],
  added: readonly DioramaCue[],
  now: number
): DioramaCue[] {
  const byId = new Map<string, DioramaCue>()
  for (const c of [...kept, ...added]) {
    if (c.until > now) {
      byId.set(`${c.kind}|${c.key}`, c)
    }
  }
  return [...byId.values()]
}

/** How far along `c` is at `t`: 0 to 1 while it plays, outside that range otherwise. */
export const dioramaCuePhase = (c: DioramaCue, t: number): number =>
  (t - c.start) / (c.until - c.start)

/** The member the lead stands by: the first who asks on a reachable island, unless it cannot work. */
export function dioramaAskerOf(input: TeamSceneInput, layout: DioramaLayout): string | null {
  if (input.lead.activity === 'blocked') {
    return null
  }
  const reachable = new Set(
    layout.islands.flatMap((i) => (i.reachable ? i.plots.flatMap((p) => p.key ?? []) : []))
  )
  return input.members.find((m) => m.activity === 'needsYou' && reachable.has(m.key))?.key ?? null
}

/**
 * The lead's trip after a read at `now`: kept while its asker still asks, else a new one from that
 * asker to the next, or home. None before anyone has asked, so the lead stays at the castle. A
 * new trip waits until the lead has reached the last asker and carries the walk there as `before`,
 * so it never jumps mid-walk; one that has not set out yet just takes the new destination.
 */
export function dioramaAttendCueOf(
  prev: DioramaCue | undefined,
  input: TeamSceneInput,
  layout: DioramaLayout,
  now: number,
  pace: DioramaPace,
  /** The steward's boats away, as the stage gives the lead's round: its waits for them count. */
  boatAway: readonly DioramaBoatAway[],
  /** The steward's lines under way, which the lead's round may wait for. */
  stewardRounds: readonly DioramaLeadRound[],
  /** Where each member stands as the stage draws it, so the kept trip is timed as it is drawn. */
  stands: ReadonlyMap<string, DioramaPoint>
): DioramaCue | null {
  const to = dioramaAskerOf(input, layout) ?? ''
  if (prev ? prev.key === to : to === '') {
    return prev ?? null
  }
  // Why kept in the cue: read again later, a line begun since would re-route a trip under way.
  const stewards = stewardRounds
  // Why kept like the lines: a visit ended is dropped from the next read, and a round that no
  // longer waited for its boat moved the lead on at once (review F3).
  const boats = [...boatAway]
  if (!prev) {
    return { ...cue('attend', to, 'ask', now), from: '', stewards, boats, stands }
  }
  // Why the boats away: timed without its wait at the pier, the lead was taken as arrived while it
  // still waited, and the next trip set off from the far member (review F1).
  const timing = { layout, pace, boatAway, stands }
  const departs = departureOf(prev, timing)
  if (departs > now) {
    return {
      ...prev,
      key: to,
      stewards,
      boats: dioramaBoatsJoined(prev.boats ?? [], boats),
      stands: standsWith(prev.stands ?? stands, stands, to)
    }
  }
  const trip = dioramaCueTripOf({ ...prev, from: prev.from ?? '' })
  // Why its round's arrival, not the late count: `start` says when the lead sets out on it.
  const next = {
    ...cue('attend', to, 'ask', Math.max(now, arrivalOf(trip, timing, false))),
    from: prev.key,
    stewards,
    boats,
    // Why the last asker's spot as it was: the lead stands there now, where that trip put it.
    stands: standsWith(stands, prev.stands ?? stands, prev.key)
  }
  const left = dioramaTripTakenOf(prev)
  // Why none behind it once there, by the late count: the lead stands at its last spot, found
  // again from that trip's own lines, so the chain never grows with each ask (review F1).
  if (arrivalOf(trip, timing) <= now) {
    return left.length > 0 ? { ...next, fromTaken: left } : next
  }
  // Why one trip back: it sets out when its round has it set out, from the spot the trip before it
  // left, so the round never replays more than one trip.
  const taken = prev.before ? dioramaTripTakenOf(prev.before) : (prev.fromTaken ?? [])
  const before: DioramaCueTrip = {
    from: prev.from ?? '',
    key: prev.key,
    start: departs,
    // Why kept without a trip before it: its spot is still the one picked when it was planned.
    planned: prev.planned ?? prev.start,
    stewards: prev.stewards,
    ...(prev.boats?.length ? { boats: prev.boats } : {}),
    ...(prev.stands ? { stands: prev.stands } : {}),
    ...(taken.length > 0 ? { fromTaken: taken } : {})
  }
  return { ...next, before, planned: now }
}

/** `base`, with `key`'s stand taken from `from`. */
const standsWith = (
  base: ReadonlyMap<string, DioramaPoint>,
  from: ReadonlyMap<string, DioramaPoint>,
  key: string
): ReadonlyMap<string, DioramaPoint> => {
  const at = from.get(key)
  return at ? new Map([...base, [key, at]]) : base
}

type CueTiming = {
  layout: DioramaLayout
  pace: DioramaPace
  boatAway: readonly DioramaBoatAway[]
  stands: ReadonlyMap<string, DioramaPoint>
}

/** When the lead sets out on `prev`, as its round times it now. */
const departureOf = (prev: DioramaCue, timing: CueTiming): number =>
  prev.before
    ? Math.max(prev.planned ?? -Infinity, arrivalOf(dioramaCueTripOf(prev.before), timing, false))
    : prev.start

/**
 * When the lead, on `trip`, stands at its last member. Why every line by default: a steward
 * line may end before or after the lead comes by, and counted late, the lead's
 * next trip is replayed from its real round, never jumps.
 */
function arrivalOf(trip: DioramaLeadTrip, timing: CueTiming, waitForEverySteward = true): number {
  const { layout } = timing
  const round = dioramaLeadRoundOf({
    layout,
    roads: dioramaRoadNet(layout),
    water: dioramaWaterGrid(layout),
    trip,
    pace: timing.pace,
    stands: timing.stands,
    boatAway: timing.boatAway,
    waitForEverySteward
  })
  return round.steps.at(-1)!.start
}

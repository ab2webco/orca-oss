import { describe, expect, it } from 'vitest'
import { dioramaAttendCueOf, dioramaCueTripOf, type DioramaCue } from './team-diorama-cues'
import type { DioramaAction, DioramaPlotView } from './team-diorama-actions'
import { teamDioramaLayoutOf, type DioramaMachine } from './team-diorama-layout'
import { dioramaLeadAt } from './team-diorama-lead-at'
import { dioramaLeadRoundOf, type DioramaPace } from './team-diorama-lead-round'
import { dioramaMemberStandsOf } from './team-diorama-member-stands'
import { dioramaWaterGrid } from './team-diorama-nav'
import { dioramaRoadNet } from './team-diorama-roads'
import {
  dioramaStewardBoatsAway,
  dioramaStewardRoundsAway,
  dioramaStewardTripsOf
} from './team-diorama-steward-trips'
import type { Scene3dStewardVisit } from './team-scene3d-steward'
import type { TeamSceneInput } from './team-scene-types'

// ORCA-1692 review F1: after one steward line, the lead's trip kept every trip before it, so each
// ask made the chain one longer and every read replayed all of them.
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
const KEYS = ['a', 'b', 'x', 'y']
const home = layout.homeDocks[layout.islands.find((i) => !i.home)!.column]!
const post: [number, number] = [home.end[0] - 3, home.end[1] - 3]

const inputOf = (asker: string): TeamSceneInput => ({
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

/** Where members stand as the stage draws them: the asker waves, the others all play `state`. */
const standsOf = (asker: string, state: DioramaAction | null) =>
  state === null
    ? undefined
    : dioramaMemberStandsOf(
        layout,
        new Map(
          KEYS.map((key): [string, DioramaPlotView] => [
            key,
            {
              action: key === asker ? 'signal' : state,
              stage: 2,
              fire: false,
              scaffold: null,
              flag: null,
              play: null
            }
          ])
        )
      )

const depthOf = (c: { before?: unknown } | undefined): number => {
  let n = 0
  for (let at = c?.before as { before?: unknown } | undefined; at; at = at.before as never) {
    n += 1
  }
  return n
}

/** Asks `every` seconds apart over four members; the deepest chain, the most steps, any jump. */
function asks(
  pace: DioramaPace,
  count: number,
  every: number,
  lineEach: boolean,
  state: DioramaAction | null = null
) {
  const visits: Scene3dStewardVisit[] = [
    { key: 'b', move: { at: 0, lift: 'raise', to: 'Opus', moment: 'edit' }, start: 0 }
  ]
  let cue: DioramaCue | undefined
  let deepest = 0
  let steps = 0
  const jumps: string[] = []
  let stands = standsOf('', state)
  const roundAt = (now: number) =>
    dioramaLeadRoundOf({
      layout,
      roads,
      water,
      pace,
      trip: cue
        ? dioramaCueTripOf({ ...cue, from: cue.from ?? '' })
        : { from: null, to: null, start: 0 },
      stands,
      boatAway: dioramaStewardBoatsAway(visits, now)
    })
  for (let i = 0; i < count; i++) {
    const now = i * every
    if (lineEach && i > 0) {
      const key = KEYS[(i + 2) % KEYS.length]!
      visits.push({
        key,
        move: { at: now, lift: 'lower', to: 'Sonnet', moment: 'edit' },
        start: now
      })
    }
    const asker = KEYS[i % KEYS.length]!
    // Why both rounds at the read's stands: a member taking a new spot moves the lead with it
    // whatever the cue does; only a jump the new cue makes is measured here.
    stands = standsOf(asker, state)
    const was = dioramaLeadAt(roundAt(now), now).at
    dioramaStewardTripsOf(visits, { layout, roads, water, pace, post, lead: roundAt(now) }, now)
    cue =
      dioramaAttendCueOf(
        cue,
        inputOf(asker),
        layout,
        now,
        pace,
        dioramaStewardBoatsAway(visits, now),
        dioramaStewardRoundsAway(visits, now),
        stands
      ) ?? undefined
    const round = roundAt(now)
    const is = dioramaLeadAt(round, now).at
    if (Math.hypot(is[0] - was[0], is[1] - was[1]) > 1e-6) {
      jumps.push(`ask ${i} at ${now}: ${was.join()} then ${is.join()}`)
    }
    deepest = Math.max(deepest, depthOf(cue))
    steps = Math.max(steps, round.steps.length)
  }
  return { deepest, steps, jumps }
}

describe("the Figures lead's trip after a steward line", () => {
  it.each(['normal', 'fast', 'direct'] as const)(
    'keeps no chain of old trips over 120 asks an hour apart (%s)',
    (pace) => {
      const run = asks(pace, 120, 3600, false)
      expect(run.jumps).toEqual([])
      expect(run.deepest).toBeLessThanOrEqual(1)
      expect(run.steps).toBeLessThan(30)
    }
  )

  it.each(['normal', 'fast', 'direct'] as const)(
    'keeps one trip back over 120 asks 8 s apart, the lead always on its way (%s)',
    (pace) => {
      const run = asks(pace, 120, 8, false)
      expect(run.jumps).toEqual([])
      expect(run.deepest).toBeLessThanOrEqual(1)
      expect(run.steps).toBeLessThan(30)
    }
  )

  it('keeps no chain when every ask comes with a new steward line', () => {
    const run = asks('normal', 120, 3600, true)
    expect(run.jumps).toEqual([])
    expect(run.deepest).toBeLessThanOrEqual(1)
    expect(run.steps).toBeLessThan(30)
  })
})

// ORCA-1692 review F1 (b3dabe2): the cue timed the kept trip at the default spots while the drawn
// round used where each member stands, so the lead jumped up to 26 units at a new ask.
describe("the Figures lead's kept trip where members really stand", () => {
  const STATES = ['wait', 'repair', 'idle', 'inspect'] as const
  const PACES = ['normal', 'fast', 'direct'] as const
  const cases = STATES.flatMap((state) =>
    PACES.flatMap((pace) =>
      [2, 4, 8].flatMap((every) => [false, true].map((line) => [state, pace, every, line] as const))
    )
  )
  it.each(cases)(
    'others at %s, %s pace, asks %i s apart, steward lines %s',
    (state, pace, every, line) => {
      const run = asks(pace, 60, every, line, state)
      expect(run.jumps).toEqual([])
      expect(run.deepest).toBeLessThanOrEqual(1)
    }
  )
})

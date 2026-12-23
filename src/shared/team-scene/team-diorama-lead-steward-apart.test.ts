import { describe, expect, it } from 'vitest'
import { teamDioramaLayoutOf, type DioramaMachine, type DioramaPoint } from './team-diorama-layout'
import { dioramaLeadAt } from './team-diorama-lead-at'
import { dioramaLeadRoundOf, type DioramaLeadRound } from './team-diorama-lead-round'
import { dioramaWaterGrid } from './team-diorama-nav'
import { DIORAMA_BODY_CLEAR, dioramaRoadNet } from './team-diorama-roads'
import { dioramaStewardRoundsAway, dioramaStewardTripsOf } from './team-diorama-steward-trips'
import type { Scene3dStewardVisit } from './team-scene3d-steward'

// ORCA-1692 review F3: the lead sent to a member the steward was already telling stopped on the
// steward's own spot; the steward kept off the lead, never the reverse.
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
const home = layout.homeDocks[layout.islands.find((i) => !i.home)!.column]!
const post: DioramaPoint = [home.end[0] - 3, home.end[1] - 3]
const move = { at: 1, lift: 'raise' as const, to: 'Opus', moment: 'edit' }

const talking = (round: DioramaLeadRound, t: number) =>
  round.steps.some(
    (s) => s.kind === 'hold' && s.pose === 'talk' && t >= s.start && t < s.start + s.dur
  )

/** The nearest the lead and the steward come while either says its line, and when. */
function closest(key: string, leadStart: number): { gap: number; at: number } {
  const visits: Scene3dStewardVisit[] = [{ key, move, start: 0 }]
  const trip = dioramaStewardTripsOf(visits, { layout, roads, water, pace: 'normal', post }, 0)[0]!
  const lead = dioramaLeadRoundOf({
    layout,
    roads,
    water,
    pace: 'normal',
    trip: {
      from: null,
      to: key,
      start: leadStart,
      stewards: dioramaStewardRoundsAway(visits, leadStart)
    },
    boatAway: []
  })
  let best = { gap: Infinity, at: 0 }
  for (let t = leadStart; t < trip.end + 30; t += 0.05) {
    if (!talking(lead, t) && !talking(trip.round, t)) {
      continue
    }
    const [l, s] = [dioramaLeadAt(lead, t).at, dioramaLeadAt(trip.round, t).at]
    const gap = Math.hypot(l[0] - s[0], l[1] - s[1])
    best = gap < best.gap ? { gap, at: t } : best
  }
  return best
}

describe('the Figures lead sent to a member the steward is telling', () => {
  it('keeps a body apart from the steward while either talks, on the home island and the far one', () => {
    for (const key of ['a', 'x']) {
      for (const start of [0, 2.5, 5, 7.5, 10]) {
        const { gap, at } = closest(key, start)
        expect(gap, `${key} from ${start}, at ${at.toFixed(2)}`).toBeGreaterThanOrEqual(
          DIORAMA_BODY_CLEAR - 1e-6
        )
      }
    }
  })
})

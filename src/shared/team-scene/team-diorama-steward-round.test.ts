import { describe, expect, it } from 'vitest'
import { teamDioramaLayoutOf, type DioramaMachine } from './team-diorama-layout'
import { dioramaLeadAt } from './team-diorama-lead-at'
import type { DioramaPace } from './team-diorama-lead-round'
import { dioramaWaterGrid } from './team-diorama-nav'
import { dioramaRoadNet } from './team-diorama-roads'
import { DIORAMA_STEWARD_TELL, dioramaStewardRoundOf } from './team-diorama-steward-round'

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
const visit = (key: string, start = 10) =>
  dioramaStewardRoundOf({ layout, roads, water, pace: 'normal', post, key, start })!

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

  it('walks to the boat moored at the pier, rows to the island, steps off, and comes back the same way', () => {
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

  it('holds its line at full length at every pace, as the lead does (ORCA-1692)', () => {
    for (const pace of ['normal', 'fast', 'direct'] as DioramaPace[]) {
      const trip = dioramaStewardRoundOf({
        layout,
        roads,
        water,
        pace,
        post,
        key: 'x',
        start: 10
      })!
      expect(trip.tell.dur, pace).toBe(DIORAMA_STEWARD_TELL)
    }
  })
})

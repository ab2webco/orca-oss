import * as THREE from 'three'
import { describe, expect, it } from 'vitest'
import {
  DIORAMA_GATE,
  teamDioramaLayoutOf,
  type DioramaPoint
} from '../../../../shared/team-scene/team-diorama-layout'
import { dioramaBoatAt } from '../../../../shared/team-scene/team-diorama-lead-at'
import { dioramaWaterGrid } from '../../../../shared/team-scene/team-diorama-nav'
import { dioramaRoadNet } from '../../../../shared/team-scene/team-diorama-roads'
import { dioramaStewardRoundOf } from '../../../../shared/team-scene/team-diorama-steward-round'
import type {
  TeamSceneActivity,
  TeamSceneInput
} from '../../../../shared/team-scene/team-scene-types'
import { DAY, dioramaKit } from './team-diorama-kit'
import { dioramaLeadActor } from './team-diorama-lead-actor'
import { dioramaCuesAfter, dioramaMoments } from './team-diorama-read'
import { dioramaStandOf } from '../../../../shared/team-scene/team-diorama-lead-round'

const layout = teamDioramaLayoutOf([
  { key: '', name: '', home: true, reachable: true, members: ['a', 'b'], cap: null, taken: 0 },
  { key: 'm2', name: 'm2', home: false, reachable: true, members: ['x'], cap: 2, taken: 0 }
])
const team = (asking: string | null): TeamSceneInput => ({
  lead: { key: 'lead', name: 'Lead', characterKey: null, activity: 'working' },
  advisor: null,
  members: ['a', 'b', 'x'].map((key) => ({
    key,
    name: key,
    characterKey: null,
    activity: (key === asking ? 'needsYou' : 'working') as TeamSceneActivity,
    reportId: null,
    mergedPr: null,
    site: { stage: 2, broken: false }
  }))
})
const kit = () =>
  dioramaKit(DAY, { attention: '#e40014', done: '#15803d', working: '#0369a1', risk: '#b45309' })
const leadAt = (input: TeamSceneInput, reads: number[]) => {
  const moments = dioramaMoments()
  let cues = dioramaCuesAfter(moments, input, layout, reads[0]!, false, 'normal', [], [], new Map())
  for (const at of reads.slice(1)) {
    cues = dioramaCuesAfter(moments, input, layout, at, false, 'normal', [], [], new Map())
  }
  return dioramaLeadActor(kit(), new THREE.Group(), {
    layout,
    input,
    cues,
    lite: true,
    pace: 'normal'
  })
}
const stand = (key: string) => {
  const plot = layout.islands.flatMap((i) => i.plots).find((p) => p.key === key)!
  return dioramaStandOf(plot)
}
const fromGate = (p: THREE.Vector3) => Math.hypot(p.x - DIORAMA_GATE[0], p.z - DIORAMA_GATE[1])

// ORCA-1336: the lead leaves the castle only for a real event, as in the 3D Office.
describe('the diorama lead', () => {
  it('stays at the castle while everyone works and nobody asks', () => {
    const lead = leadAt(team(null), [0, 5, 30])
    for (let t = 0; t < 120; t += 0.25) {
      lead.tick(t)
      expect(fromGate(lead.figure.g.position)).toBeLessThan(0.5)
    }
  })

  it('walks to the member who asks and is still beside it long after', () => {
    const lead = leadAt(team('x'), [0, 5])
    lead.tick(0)
    expect(fromGate(lead.figure.g.position)).toBeLessThan(0.5)
    lead.tick(2)
    expect(fromGate(lead.figure.g.position)).toBeGreaterThan(0.5)
    lead.tick(300)
    const at = lead.figure.g.position.clone()
    lead.tick(900)
    expect(lead.figure.g.position.distanceTo(at)).toBeLessThan(1e-6)
    expect(fromGate(at)).toBeGreaterThan(3)
  })
})

// ORCA-1360: an asker answered before the lead reaches it must not make the lead skip its walk.
describe('the diorama lead whose asker is answered on the way', () => {
  type Reads = [number, string | null][]
  // Why b moved: the stage plans with where members stand, the cue with their plots' default spots.
  const moved = new Map([['b', [stand('b')[0] - 1.5, stand('b')[1] + 1] as [number, number]]])
  const stageAfter = (reads: Reads, stands?: typeof moved) => {
    const moments = dioramaMoments()
    let cues = dioramaCuesAfter(moments, team(null), layout, 0, false, 'normal', [], [], new Map())
    for (const [at, asking] of reads) {
      cues = dioramaCuesAfter(moments, team(asking), layout, at, false, 'normal', [], [], new Map())
    }
    const input = team(reads.at(-1)![1])
    const args = { layout, input, cues, lite: true, pace: 'normal' as const, stands }
    return dioramaLeadActor(kit(), new THREE.Group(), args)
  }
  const where = (lead: ReturnType<typeof stageAfter>, t: number) => {
    lead.tick(t)
    return lead.figure.g.position.clone()
  }

  it.each([
    ['b', 'a'],
    ['b', null],
    ['x', 'a'],
    ['x', null]
  ])('keeps the lead on its walk to %s when it is answered and %s asks next', (asker, next) => {
    const asked = stageAfter([[5, asker]])
    const answered = stageAfter([
      [5, asker],
      [6, next]
    ])
    // Every trip here takes longer than 10 s to reach its asker.
    for (const t of [6, 6.5, 8, 10]) {
      expect(where(answered, t).distanceTo(where(asked, t))).toBeLessThan(0.05)
    }
  })

  /** `'5:b 6:-'`: b asks at 5, nobody at 6. */
  const readsOf = (spec: string): Reads =>
    spec
      .split(' ')
      .map((r) => [Number(r.split(':')[0]), r.split(':')[1] === '-' ? null : r.split(':')[1]!])
  const cases: [string, typeof moved | undefined][] = [
    ['5:b 6:a', undefined],
    ['5:b 6:-', undefined],
    ['5:b 6:- 7:a', undefined],
    ['5:x 6:-', undefined],
    ['5:b 6:a', moved]
  ]
  it.each(cases)(
    'finishes the walk, then goes on without standing by the answered asker: %s',
    (spec, stands) => {
      const reads = readsOf(spec)
      const answeredSpot = where(stageAfter([reads[0]!], stands), 600)
      const lead = stageAfter(reads, stands)
      // Why from the last build: the jump is between the stage before this read and the one after.
      let last = where(stageAfter(reads.slice(0, -1), stands), reads.at(-1)![0])
      let standing = 0
      for (let t = reads.at(-1)![0]; t < 120; t += 0.05) {
        const at = where(lead, t)
        expect(Math.hypot(at.x - last.x, at.z - last.z)).toBeLessThan(0.14)
        standing += at.distanceTo(answeredSpot) < 1e-3 ? 0.05 : 0
        last = at
      }
      expect(standing).toBeLessThan(0.5)
      const next = reads.at(-1)![1]
      const end = next ? where(stageAfter([[1, next]], stands), 600) : null
      const at = where(lead, 600)
      expect(end ? at.distanceTo(end) : fromGate(at)).toBeLessThan(0.05)
    }
  )
})

// ORCA-1550: the lead stepped about 1 unit and dropped to its seat in one frame at the boat.
describe('the diorama lead at its boat', () => {
  const trip = (reads: [number, string | null][]) => {
    const moments = dioramaMoments()
    let cues = dioramaCuesAfter(moments, team(null), layout, 0, false, 'normal', [], [], new Map())
    for (const [at, asking] of reads) {
      cues = dioramaCuesAfter(moments, team(asking), layout, at, false, 'normal', [], [], new Map())
    }
    const input = team(reads.at(-1)![1])
    return dioramaLeadActor(kit(), new THREE.Group(), {
      layout,
      input,
      cues,
      lite: true,
      pace: 'normal'
    })
  }
  it.each([
    ['to the remote island', [[5, 'x']] as [number, string | null][], 5],
    [
      'back from it',
      [
        [5, 'x'],
        [30, null]
      ] as [number, string | null][],
      30
    ]
  ])('steps in and out of it a frame at a time %s', (_, reads, from) => {
    const lead = trip(reads)
    lead.tick(from)
    let last = lead.figure.g.position.clone()
    let maxGround = 0
    let maxRise = 0
    for (let t = from + 0.05; t < from + 40; t += 0.05) {
      lead.tick(t)
      const at = lead.figure.g.position
      maxGround = Math.max(maxGround, Math.hypot(at.x - last.x, at.z - last.z))
      maxRise = Math.max(maxRise, Math.abs(at.y - last.y))
      last = at.clone()
    }
    // A walk frame at its eased peak: 1.5 x 1.8 u/s x 0.05 s; it sinks 1.5 over the step, not at once.
    expect(maxGround).toBeLessThan(0.14)
    expect(maxRise).toBeLessThan(0.2)
  })

  // The boat turned from its moored heading to its course in one frame as the row began.
  it.each([
    ['to the remote island', [[5, 'x']] as [number, string | null][], 5],
    [
      'back from it',
      [
        [5, 'x'],
        [30, null]
      ] as [number, string | null][],
      30
    ]
  ])('turns the boat a little at a time %s', (_, reads, from) => {
    const world = new THREE.Group()
    const moments = dioramaMoments()
    let cues = dioramaCuesAfter(moments, team(null), layout, 0, false, 'normal', [], [], new Map())
    for (const [at, asking] of reads) {
      cues = dioramaCuesAfter(moments, team(asking), layout, at, false, 'normal', [], [], new Map())
    }
    const input = team(reads.at(-1)![1])
    const lead = dioramaLeadActor(kit(), world, { layout, input, cues, lite: true, pace: 'normal' })
    const boats = world.children.filter((o) => o !== lead.figure.g)
    expect(boats.length).toBeGreaterThan(0)
    lead.tick(from)
    let last = boats.map((b) => b.rotation.y)
    let maxTurn = 0
    for (let t = from + 0.05; t < from + 40; t += 0.05) {
      lead.tick(t)
      boats.forEach((b, i) => {
        const d = Math.abs(((b.rotation.y - last[i]! + Math.PI * 3) % (Math.PI * 2)) - Math.PI)
        maxTurn = Math.max(maxTurn, d)
      })
      last = boats.map((b) => b.rotation.y)
    }
    expect(maxTurn).toBeLessThan(Math.PI / 6)
  })
})

// Review M12: the lead's actor draws every column's boat, so it must follow the steward's rows too.
describe('the diorama boats while the steward rows one', () => {
  it('draws the boat where the steward rows it, not moored at home', () => {
    const world = new THREE.Group()
    const lead = dioramaLeadActor(kit(), world, {
      layout,
      input: team(null),
      cues: [],
      lite: true,
      pace: 'normal'
    })
    const trip = dioramaStewardRoundOf({
      layout,
      roads: dioramaRoadNet(layout),
      water: dioramaWaterGrid(layout),
      pace: 'normal',
      post: [-3.6, 4.6],
      key: 'x',
      start: 10
    })!
    lead.shareBoats(trip.round)
    const row = trip.round.steps.find((s) => s.kind === 'row')!
    if (row.kind !== 'row') {
      throw new Error('no row')
    }
    const t = row.start + row.dur / 2
    const home = layout.homeDocks[row.column]!.boat
    const rowed = dioramaBoatAt(trip.round, row.column, home, t).at
    expect(Math.hypot(rowed[0] - home[0], rowed[1] - home[1])).toBeGreaterThan(2)
    lead.tick(t)
    const near = (at: DioramaPoint) =>
      world.children.some((c) => Math.hypot(c.position.x - at[0], c.position.z - at[1]) < 0.05)
    expect(near(rowed)).toBe(true)
    expect(near(home)).toBe(false)
  })
})

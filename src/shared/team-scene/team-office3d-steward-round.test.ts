import { describe, expect, it } from 'vitest'
import type { TeamHost, TeamMemberCard } from '../team-panel-model-types'
import { polyAt } from './team-diorama-nav'
import {
  OFFICE3D_BALCONY_Y,
  OFFICE3D_PITCH,
  teamOffice3dLayoutOf,
  type Office3dPoint
} from './team-office3d-layout'
import { office3dStewardRoundOf } from './team-office3d-steward-round'
import { office3dTraffic, office3dTrafficRead } from './team-office3d-traffic'
import { OFFICE3D_WALK } from './team-office3d-trip'
import { office3dWalkerAt } from './team-office3d-walkers'
import type { TeamSceneFloor } from './team-scene-floors'
import type { TeamSceneInput } from './team-scene-types'

const card = (paneKey: string) => ({ paneKey }) as unknown as TeamMemberCard
const host = (name: string): TeamHost =>
  name ? { kind: 'remote', name, environmentId: `env-${name}`, reachable: true } : { kind: 'local' }
const floor = (key: string, keys: string[]): TeamSceneFloor => ({
  key,
  host: host(key),
  members: keys.map(card),
  cap: 5,
  running: keys.length,
  reachable: true,
  lead: key === '',
  taken: 0,
  free: 5 - keys.length
})
const building = (leadAdvisor: boolean) =>
  teamOffice3dLayoutOf([floor('', ['a', 'b']), floor('m2', ['c'])], { leadAdvisor, steward: true })
const move = { at: 1, lift: 'raise' as const, to: 'Opus 5.5 · high', moment: 'edit' }
const UP = OFFICE3D_BALCONY_Y / OFFICE3D_PITCH

describe("the steward's trip in the 3D Office", () => {
  it('needs its office: a team without one gets no trip', () => {
    const layout = teamOffice3dLayoutOf([floor('', ['a'])], { steward: false, leadAdvisor: false })
    expect(office3dStewardRoundOf({ layout, key: 'a', move, pace: undefined })).toBeNull()
  })

  it.each([false, true])(
    'walks from its chair to a member on its floor and back to sit, with Jev beside it: %s',
    (advisor) => {
      const layout = building(advisor)
      const round = office3dStewardRoundOf({ layout, key: 'a', move, pace: undefined })!
      const room = layout.floors[1]!.stewardOffice!
      expect(round.steps.some((s) => s.kind === 'ride')).toBe(false)
      const tell = round.steps.find((s) => s.kind === 'hold' && s.note)
      expect(tell).toMatchObject({ pose: 'talk', floor: 1, note: { key: 'a', move } })
      const last = round.steps.at(-1)!
      expect(last).toMatchObject({ kind: 'hold', pose: 'desk', at: room.chair, floor: 1 + UP })
      expect(round.steps[0]).toMatchObject({ kind: 'hold', at: room.chair, floor: 1 + UP })
    }
  )

  it("never walks through the lead's desk or chair on the lead's floor", () => {
    const layout = building(true)
    const office = layout.floors[1]!.office!
    const round = office3dStewardRoundOf({ layout, key: 'b', move, pace: undefined })!
    const desk = { x0: office.x + 0.9, x1: office.x + 3, z0: 2.1, z1: 3.1 }
    const chair: Office3dPoint = [office.x + 1.95, 1.65]
    for (const s of round.steps) {
      if (s.kind !== 'walk' || s.floor !== 1 || s.climb) {
        continue
      }
      for (let d = 0; d <= s.cum.at(-1)!; d += 0.05) {
        const [x, z] = polyAt(s.pts, s.cum, d).at
        const inDesk = x > desk.x0 && x < desk.x1 && z > desk.z0 && z < desk.z1
        expect(inDesk, `through the desk at ${x}, ${z}`).toBe(false)
        expect(Math.hypot(x - chair[0], z - chair[1])).toBeGreaterThan(0.6)
      }
    }
  })

  it('rides the lift to a member on another floor and back, and keeps its size all the way', () => {
    const layout = building(false)
    const round = office3dStewardRoundOf({ layout, key: 'c', move, pace: undefined })!
    expect(round.steps.filter((s) => s.kind === 'ride')).toHaveLength(2)
    expect(round.steps.find((s) => s.kind === 'hold' && s.note)).toMatchObject({ floor: 2 })
    for (let t = 0; t < round.total; t += 0.25) {
      expect(office3dWalkerAt(round, t).blink).toBe(1)
    }
  })

  it('goes down the stair between the balcony and the floor, not through the slab', () => {
    const layout = building(false)
    const round = office3dStewardRoundOf({ layout, key: 'a', move, pace: undefined })!
    const stair = round.steps.find((s) => s.kind === 'walk' && s.climb)!
    const mid = office3dWalkerAt(round, stair.start + stair.dur / 2)
    expect(mid.floor).toBeGreaterThan(1)
    expect(mid.floor).toBeLessThan(1 + UP)
  })

  it('takes the stair at walking pace along its rise too, so a storey is never a jump', () => {
    for (const [pace, speed] of [
      ['normal', 1],
      ['fast', 2.5]
    ] as const) {
      const round = office3dStewardRoundOf({ layout: building(false), key: 'a', move, pace })!
      const stairs = round.steps.filter((s) => s.kind === 'walk' && s.climb)
      expect(stairs).toHaveLength(2)
      for (const s of stairs) {
        if (s.kind !== 'walk') {
          continue
        }
        const length = Math.hypot(s.cum.at(-1)!, OFFICE3D_BALCONY_Y)
        expect(s.dur, pace).toBeCloseTo(length / (OFFICE3D_WALK * speed), 6)
        expect(s.dur, pace).toBeGreaterThan(pace === 'fast' ? 1 : 2.5)
      }
    }
  })

  it('holds its line at full length at every pace, as the lead does (ORCA-1692)', () => {
    const tells = ['normal', 'fast', 'direct'].map(
      (pace) =>
        office3dStewardRoundOf({ layout: building(false), key: 'c', move, pace })!.steps.find(
          (s) => s.kind === 'hold' && s.note
        )!.dur
    )
    expect(new Set(tells).size).toBe(1)
  })

  it('keeps at most three visits waiting, dropping the oldest, as the 2D queue does', () => {
    const six = teamOffice3dLayoutOf([floor('', ['a', 'b', 'c']), floor('m2', ['d', 'e', 'f'])], {
      leadAdvisor: false,
      steward: true
    })
    const keys = ['a', 'b', 'c', 'd', 'e', 'f']
    const team = (moved: string[], at = 1): TeamSceneInput => ({
      lead: { key: 'lead', name: 'Lead', characterKey: null, activity: 'working' },
      advisor: null,
      steward: true,
      members: keys.map((key) => ({
        key,
        name: key,
        characterKey: null,
        activity: 'working' as const,
        reportId: null,
        mergedPr: null,
        site: { stage: 1, broken: false },
        ...(moved.includes(key) ? { steward: { ...move, at } } : {})
      }))
    })
    const traffic = office3dTraffic()
    office3dTrafficRead(traffic, six, team([]), 0, 'normal')
    office3dTrafficRead(traffic, six, team(keys), 1, 'normal')
    const told = () =>
      traffic.steward!.steps.flatMap((s) => (s.kind === 'hold' && s.note?.key ? [s.note.key] : []))
    const waiting = () => traffic.stewardWaiting.map((w) => w.key)
    // d is under way; e and f wait, and have booked nothing.
    expect(told()).toEqual(['d'])
    expect(waiting()).toEqual(['e', 'f'])
    // Two more moves: the oldest waiting one, e, gives way.
    office3dTrafficRead(
      traffic,
      six,
      {
        ...team(keys),
        members: team(keys).members.map((m) =>
          m.key === 'a' || m.key === 'b' ? { ...m, steward: { ...move, at: 9 } } : m
        )
      },
      2,
      'normal'
    )
    expect(told()).toEqual(['d'])
    expect(waiting()).toEqual(['f', 'a', 'b'])
  })

  it('gives back the cab rides of the visits it drops, so no ride carries nobody', () => {
    const six = teamOffice3dLayoutOf([floor('', ['a', 'b', 'c']), floor('m2', ['d', 'e', 'f'])], {
      leadAdvisor: false,
      steward: true
    })
    const keys = ['a', 'b', 'c', 'd', 'e', 'f']
    const team = (moved: Record<string, number>): TeamSceneInput => ({
      lead: { key: 'lead', name: 'Lead', characterKey: null, activity: 'working' },
      advisor: null,
      steward: true,
      members: keys.map((key) => ({
        key,
        name: key,
        characterKey: null,
        activity: 'working' as const,
        reportId: null,
        mergedPr: null,
        site: { stage: 1, broken: false },
        ...(moved[key] ? { steward: { ...move, at: moved[key] } } : {})
      }))
    })
    const traffic = office3dTraffic()
    office3dTrafficRead(traffic, six, team({}), 0, 'normal')
    office3dTrafficRead(traffic, six, team({ d: 1, e: 1, f: 1 }), 1, 'normal')
    office3dTrafficRead(traffic, six, team({ d: 1, e: 1, f: 1, a: 2, b: 2 }), 2, 'normal')
    const walkers = [
      traffic.lead!,
      traffic.steward!,
      ...[...traffic.members.values()].map((m) => m.plan)
    ]
    const ridden = walkers.flatMap((w) => w.steps.filter((s) => s.kind === 'ride'))
    const empty = traffic.cab!.rides.filter(
      (r) =>
        (r.riders ?? 0) > 0 &&
        !ridden.some(
          (s) => Math.abs(s.start - r.start) < 1e-6 && Math.abs(s.start + s.dur - r.end) < 1e-6
        )
    )
    expect(empty).toEqual([])
  })
})

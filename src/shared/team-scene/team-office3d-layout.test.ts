import { describe, expect, it } from 'vitest'
import type { TeamHost, TeamMemberCard } from '../team-panel-model-types'
import type { TeamSceneFloor } from './team-scene-floors'
import {
  OFFICE3D_STEWARD_DESK,
  OFFICE3D_BALCONY_Y,
  OFFICE3D_LOBBY,
  OFFICE3D_WING_WIDTH,
  OFFICE3D_PITCH,
  office3dFloorWidth,
  office3dHasAdvisor,
  teamOffice3dLayoutOf
} from './team-office3d-layout'

const local: TeamHost = { kind: 'local' }
const remote = (name: string): TeamHost => ({
  kind: 'remote',
  name,
  environmentId: `env-${name}`,
  reachable: true
})
const card = (paneKey: string, over: Partial<TeamMemberCard> = {}) =>
  ({ paneKey, ...over }) as unknown as TeamMemberCard
const decided = (paneKey: string) =>
  card(paneKey, { decisions: [{ id: 'd1', verdict: 'allow', gesture: null }] })
const floor = (over: Partial<TeamSceneFloor> = {}): TeamSceneFloor => ({
  key: '',
  host: local,
  members: [card('a'), card('b')],
  cap: 5,
  running: 2,
  reachable: true,
  lead: true,
  taken: 0,
  free: 3,
  ...over
})
const remoteFloor = (name: string, over: Partial<TeamSceneFloor> = {}) =>
  floor({ key: name, host: remote(name), lead: false, ...over })

describe('the 3D Office building', () => {
  it('stacks the shared lobby at the bottom, then the lead floor, then each machine a pitch apart', () => {
    const { floors } = teamOffice3dLayoutOf([floor(), remoteFloor('m2'), remoteFloor('gpu')], {
      steward: false,
      leadAdvisor: false
    })
    expect(floors.map((f) => [f.key, f.name, f.y, f.lead, f.lobby ?? false])).toEqual([
      [OFFICE3D_LOBBY, '', 0, false, true],
      ['', '', OFFICE3D_PITCH, true, false],
      ['m2', 'm2', 2 * OFFICE3D_PITCH, false, false],
      ['gpu', 'gpu', 3 * OFFICE3D_PITCH, false, false]
    ])
    // The building's own footprint, its wing included, with no desks: taller, not wider.
    expect(floors[0]!.width).toBe(floors[1]!.width + OFFICE3D_WING_WIDTH)
    expect(floors[0]!.seats).toEqual([])
  })

  it("seats members first, then other sessions' desks, then the cap's free ones", () => {
    const [, f] = teamOffice3dLayoutOf([floor({ taken: 2, free: 1 })], {
      steward: false,
      leadAdvisor: false
    }).floors
    expect(f!.seats.map((s) => [s.kind, s.key])).toEqual([
      ['member', 'a'],
      ['member', 'b'],
      ['taken', null],
      ['taken', null],
      ['free', null]
    ])
    expect(f!.used).toBe(4)
  })

  it('always draws at least five desks, and a crowded row shrinks each desk to keep its gaps', () => {
    const [, small] = teamOffice3dLayoutOf([floor({ members: [card('a')], free: 0 })], {
      steward: false,
      leadAdvisor: false
    }).floors
    expect(small!.seats).toHaveLength(5)
    expect(small!.scale).toBe(1)
    const crowd = Array.from({ length: 9 }, (_, i) => card(`m${i}`))
    const [, big] = teamOffice3dLayoutOf([floor({ members: crowd, free: 0 })], {
      steward: false,
      leadAdvisor: false
    }).floors
    expect(big!.seats).toHaveLength(9)
    expect(big!.width).toBe(office3dFloorWidth(9))
    expect(big!.scale).toBeLessThan(1)
    const xs = big!.seats.map((s) => s.x)
    expect(xs.every((x, i) => i === 0 || x > xs[i - 1]!)).toBe(true)
    expect(xs.at(-1)).toBeLessThan(big!.width)
  })

  it('keeps each member on its desk when another leaves, and a newcomer takes the hole', () => {
    const first = teamOffice3dLayoutOf([floor({ members: [card('a'), card('b'), card('c')] })], {
      steward: false,
      leadAdvisor: false
    })
    const after = teamOffice3dLayoutOf([floor({ members: [card('a'), card('c'), card('d')] })], {
      steward: false,
      leadAdvisor: false,
      previous: first.order
    })
    expect(after.floors[1]!.seats.slice(0, 3).map((s) => s.key)).toEqual(['a', 'd', 'c'])
  })

  it("puts the lead's office on the lead's floor only", () => {
    const { floors } = teamOffice3dLayoutOf([floor(), remoteFloor('m2')], {
      steward: false,
      leadAdvisor: false
    })
    expect(floors[1]!.office?.x).toBe(floors[1]!.width)
    expect(floors[0]!.office).toBeNull()
    expect(floors[2]!.office).toBeNull()
  })
})

describe('one Jev per machine, only where its plugin has spoken', () => {
  it("draws the lead floor's Jev from the team's Jev row", () => {
    expect(office3dHasAdvisor(floor(), true)).toBe(true)
    expect(office3dHasAdvisor(floor(), false)).toBe(false)
  })

  it("draws another floor's Jev from a decision in one of its panes, never the lead's line", () => {
    expect(office3dHasAdvisor(remoteFloor('m2'), true)).toBe(false)
    expect(
      office3dHasAdvisor(remoteFloor('m2', { members: [card('a'), decided('b')] }), false)
    ).toBe(true)
  })

  it('gives a floor without its Jev no control room, and the lead floor a balcony', () => {
    const { floors } = teamOffice3dLayoutOf(
      [floor(), remoteFloor('m2', { members: [decided('x')] }), remoteFloor('gpu')],
      { steward: false, leadAdvisor: true }
    )
    expect(floors[0]!.controlRoom).toBeNull()
    expect(floors[1]!.controlRoom).toMatchObject({
      balcony: true,
      y: OFFICE3D_PITCH + OFFICE3D_BALCONY_Y
    })
    expect(floors[2]!.controlRoom).toMatchObject({ balcony: false, y: 2 * OFFICE3D_PITCH })
    expect(floors[3]!.controlRoom).toBeNull()
  })

  // Owner, ORCA-1692: the steward stood by the lift and read as stuck; it gets an office of its own.
  it("gives the steward its own office on the lead floor's balcony, the same with or without Jev", () => {
    const of = (leadAdvisor: boolean, steward: boolean) =>
      teamOffice3dLayoutOf([floor(), remoteFloor('m2', { members: [decided('x')] })], {
        leadAdvisor,
        steward
      }).floors
    expect(of(true, false)[1]!.stewardOffice).toBeNull()
    const alone = of(false, true)
    const shared = of(true, true)
    // Only on the lead's floor, and at the same spot whether Jev's room is beside it or not.
    expect(alone[2]!.stewardOffice).toBeNull()
    expect(shared[2]!.stewardOffice).toBeNull()
    expect(shared[1]!.stewardOffice).toEqual(alone[1]!.stewardOffice)
    const office = shared[1]!.stewardOffice!
    const lead = shared[1]!
    expect(office.y).toBe(OFFICE3D_PITCH + OFFICE3D_BALCONY_Y)
    expect(office.x + office.width).toBeCloseTo(lead.width + OFFICE3D_WING_WIDTH)
    // Jev's room gives up the balcony's right end, and its chair stays in its own part.
    const room = lead.controlRoom!
    expect(room.x + room.width).toBeCloseTo(office.x)
    expect(room.chair[0] + 0.4).toBeLessThanOrEqual(office.x)
    // Lead review: the desk stays inside the side glass and back from the front glass and the
    // floor's edge, so its base never hangs over the slab from the camera.
    const desk = OFFICE3D_STEWARD_DESK
    expect(office.desk[0] - desk.width / 2).toBeGreaterThanOrEqual(office.x + 0.1)
    expect(office.desk[0] + desk.width / 2).toBeLessThanOrEqual(office.x + office.width - 0.1)
    expect(office.desk[1] + desk.depth / 2).toBeLessThanOrEqual(office.depth - 0.5)
    expect(office.chair[1]).toBeLessThan(office.desk[1] - desk.depth / 2)
    const chairToStair = Math.hypot(
      office.chair[0] - office.stair[0],
      office.chair[1] - office.stair[1]
    )
    expect(chairToStair).toBeGreaterThan(0.5 + 0.4)
    // Jev and the steward sit apart, the partition and the stair between them.
    expect(office.chair[0] - room.chair[0]).toBeGreaterThanOrEqual(2.1)
    // Without a steward, Jev keeps the whole balcony.
    expect(of(true, false)[1]!.controlRoom!.width).toBe(OFFICE3D_WING_WIDTH)
  })
})

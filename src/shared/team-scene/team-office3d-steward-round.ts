import { dioramaPaceOf } from './team-diorama-lead-round'
import { office3dCab, type Office3dCab } from './team-office3d-elevator'
import {
  OFFICE3D_AISLE_Z,
  OFFICE3D_BALCONY_Y,
  OFFICE3D_PITCH,
  OFFICE3D_SEAT_Z,
  OFFICE3D_WING_WIDTH,
  office3dStandBeside,
  type Office3dLayout,
  type Office3dPoint
} from './team-office3d-layout'
import { office3dTripOf, type Office3dRound } from './team-office3d-trip'
import type { TeamSceneStewardMove } from './team-scene-types'

// Why its own trip on the building's clock: the steward leaves its office, takes the stair and
// the lift like the lead, at its own size, and comes back to sit (owner, ORCA-1692).

/** Seconds it stands by the member with its raise or lower and its line. */
export const OFFICE3D_STEWARD_TELL = 4
const REST = 4

/** The balcony's height in floors, where the steward's office is. */
const UP = OFFICE3D_BALCONY_Y / OFFICE3D_PITCH

/**
 * Its way from its chair to the lead office's door: behind its chair, down the spiral stair, then
 * right of the lead's desk and in front of the guest chairs, never through the lead or its desk.
 * The stair leg carries `down`: the floors it descends.
 */
export function office3dStewardWayOut(
  officeX: number,
  room: { chair: Office3dPoint; stair: Office3dPoint }
): { pts: Office3dPoint[]; down: number }[] {
  const { stair } = room
  const spiral: Office3dPoint[] = Array.from({ length: 11 }, (_, i) => {
    const a = Math.PI * 2 - (i / 10) * Math.PI * 2.5
    return [stair[0] + Math.sin(a) * 0.25, stair[1] + Math.cos(a) * 0.25]
  })
  const right = officeX + OFFICE3D_WING_WIDTH - 0.3
  return [
    {
      pts: [[room.chair[0], 1.2], spiral[0]!],
      down: 0
    },
    { pts: spiral.slice(1), down: UP },
    {
      pts: [
        [right, 1.3],
        [right, 4.6],
        [officeX + 0.6, 4.6],
        [officeX + 0.6, OFFICE3D_AISLE_Z]
      ],
      down: 0
    }
  ]
}

/**
 * One visit of the steward from its chair at `start`: to `key`'s shoulder, its line there, and back
 * to its chair, where it sits; null when the team has no steward's office or the member no seat.
 */
export function office3dStewardRoundOf(args: {
  layout: Office3dLayout
  key: string
  move: TeamSceneStewardMove
  pace: string | undefined
  start?: number
  cab?: Office3dCab
  queued?: (floor: number, t: number) => number
}): Office3dRound | null {
  const { speed, jump } = dioramaPaceOf(args.pace)
  const floors = args.layout.floors
  const leadFloor = floors.findIndex((f) => f.lead && f.stewardOffice)
  const lead = floors[leadFloor]
  const room = lead?.stewardOffice
  const floor = floors.findIndex((f) => f.reachable && f.seats.some((s) => s.key === args.key))
  const seat = floors[floor]?.seats.find((s) => s.key === args.key)
  if (!lead || !room || !seat) {
    return null
  }
  const cab = args.cab ?? office3dCab(leadFloor)
  const trip = office3dTripOf({
    floor: leadFloor + UP,
    at: room.chair,
    start: args.start ?? 0,
    cab,
    speed,
    jump,
    queued: args.queued
  })
  const stand = office3dStandBeside(seat, floors[floor]!.seats, 1)
  const face: Office3dPoint = [seat.x, OFFICE3D_SEAT_Z]
  const legs = office3dStewardWayOut(lead.width, room)
  if (jump) {
    trip.jumpTo(floor, stand)
  } else {
    trip.hold('idle', 0.4 / speed, null)
    for (const leg of legs) {
      if (leg.down) {
        trip.climb(0, -leg.down, ...leg.pts)
        trip.onFloor(leadFloor)
      } else {
        trip.walk(...leg.pts)
      }
    }
    trip.goTo(floor, stand)
  }
  // Why unscaled by pace: a faster pace hurries the walks, never the reading (owner, ORCA-1692).
  trip.hold('talk', OFFICE3D_STEWARD_TELL, face, {
    key: args.key,
    reason: 'stewarded',
    move: args.move
  })
  if (jump) {
    trip.jumpTo(leadFloor + UP, room.chair)
  } else {
    trip.goTo(leadFloor, legs.at(-1)!.pts.at(-1)!)
    // Why an index loop: the phone's older WebViews lack iterator helpers such as toArray.
    for (let i = legs.length - 1; i >= 0; i--) {
      const leg = legs[i]!
      // Why the leg before's last point: reversed, a leg ends where the one before it ended.
      const back = [...leg.pts.toReversed().slice(1), legs[i - 1]?.pts.at(-1) ?? room.chair]
      if (leg.down) {
        trip.climb(0, leg.down, ...back)
        trip.onFloor(leadFloor + UP)
      } else {
        trip.walk(...back)
      }
    }
  }
  trip.hold('desk', REST, null)
  return { steps: trip.steps, total: trip.now(), cab }
}

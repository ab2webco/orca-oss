import { dioramaPaceOf } from './team-diorama-lead-round'
import { polyAt, polyLengths } from './team-diorama-nav'
import { office3dCab, office3dCabFloorAt, type Office3dCab } from './team-office3d-elevator'
import {
  OFFICE3D_EXIT,
  OFFICE3D_JUMP,
  OFFICE3D_WALK,
  office3dTripOf,
  type Office3dRound,
  type Office3dWalkPose
} from './team-office3d-trip'
import {
  OFFICE3D_AISLE_Z,
  OFFICE3D_LIFT,
  OFFICE3D_SEAT_Z,
  OFFICE3D_WING_WIDTH,
  office3dStandBeside,
  office3dStandBehind,
  type Office3dLayout,
  type Office3dPoint
} from './team-office3d-layout'

// Why a plan, as the diorama's round: laid out once per read of the team, so any moment is a lookup.
// Each floor's advisor never walks: it sits in its own control room; the lead and the steward ride.

export {
  OFFICE3D_EXIT,
  OFFICE3D_JUMP,
  OFFICE3D_PRESS,
  OFFICE3D_WALK,
  type Office3dHoldNote,
  type Office3dRound,
  type Office3dStep,
  type Office3dWalkPose
} from './team-office3d-trip'
const WALK = OFFICE3D_WALK
const JUMP = OFFICE3D_JUMP
const DOOR = OFFICE3D_EXIT
// Why these floors: the owner could not read the visit's line in the time it held (ORCA-1692).
// Why unscaled by pace: a faster pace hurries the walks, never the reading (owner, ORCA-1692).
const TALK = 4.5
const GIVE = 3.5
const HOME_PAUSE = 4.5

/** The lead's desk in its office, and the way out of the office to the aisle. */
const homeOf = (office: { x: number }): Office3dPoint => [office.x + OFFICE3D_WING_WIDTH / 2, 1.65]
const officeDoorOf = (office: { x: number }): Office3dPoint => [office.x + 0.6, OFFICE3D_AISLE_Z]
// Why round the desk's left side: a straight line from the chair to the door went through the desk.
const besideDeskOf = (office: { x: number }): Office3dPoint => [office.x + 0.6, 1.65]

/**
 * One trip of the lead from its desk, starting at `start`: a talk with each member in `needs` (one
 * lift trip per floor, in order), then a folder handed to each in `visits`, then back to its desk.
 * Only events fill these (ORCA-1317): with none it just sits. An unreachable floor gets no visit,
 * and Direct swaps every walk and ride for a jump. `cab` is the building's one lift, shared.
 */
export function office3dLeadRoundOf(args: {
  layout: Office3dLayout
  needs: readonly string[]
  visits: readonly string[]
  pace: string | undefined
  start?: number
  cab?: Office3dCab
  /** Its place in the call-panel line it shares with the members; alone it presses at once. */
  queued?: (floor: number, t: number) => number
  /** Where it sets out from when not at its desk. */
  from?: { floor: number; at: Office3dPoint }
}): Office3dRound {
  const { speed, holdScale, jump } = dioramaPaceOf(args.pace)
  const floors = args.layout.floors
  const leadFloor = Math.max(
    0,
    floors.findIndex((f) => f.lead)
  )
  const office = floors[leadFloor]?.office ?? { x: floors[leadFloor]?.width ?? 0 }
  const home = homeOf(office)
  const cab = args.cab ?? office3dCab(leadFloor)
  const start = args.from ?? { floor: leadFloor, at: home }
  const trip = office3dTripOf({
    floor: start.floor,
    at: start.at,
    start: args.start ?? 0,
    cab,
    speed,
    jump,
    queued: args.queued,
    exit: {
      at: () => trip.floor() === leadFloor && trip.here() === home,
      path: [besideDeskOf(office), officeDoorOf(office)],
      wait: 'desk'
    }
  })
  const placeOf = (
    key: string
  ): { floor: number; stand: Office3dPoint; face: Office3dPoint } | null => {
    for (const [i, f] of floors.entries()) {
      const seat = f.seats.find((s) => s.key === key)
      if (seat) {
        const stand = office3dStandBeside(seat, f.seats)
        return f.reachable ? { floor: i, stand, face: [seat.x, OFFICE3D_SEAT_Z] } : null
      }
    }
    return null
  }
  // Why grouped: one lift trip per floor, floors in the order their first asker comes.
  const trips = new Map<number, { key: string; stand: Office3dPoint; face: Office3dPoint }[]>()
  for (const key of args.needs) {
    const place = placeOf(key)
    if (place) {
      trips.set(place.floor, [...(trips.get(place.floor) ?? []), { key, ...place }])
    }
  }
  for (const [toFloor, stands] of trips) {
    for (const { key, stand, face } of stands) {
      trip.goTo(toFloor, stand)
      trip.hold('talk', TALK, face, {
        key,
        reason: 'ciRed'
      })
    }
  }
  for (const key of args.visits) {
    const place = placeOf(key)
    if (place && !args.needs.includes(key)) {
      trip.goTo(place.floor, place.stand)
      trip.hold('give', GIVE, place.face, {
        key,
        reason: 'joined'
      })
    }
  }
  if (trip.floor() !== leadFloor || trip.here() !== home) {
    if (jump) {
      trip.jumpTo(leadFloor, home)
    } else {
      trip.goTo(leadFloor, officeDoorOf(office))
      trip.walk(besideDeskOf(office), home)
    }
  }
  trip.hold('desk', HOME_PAUSE * holdScale, null)
  return { steps: trip.steps, total: trip.now(), cab }
}

const ease = (x: number): number => {
  const k = Math.min(1, Math.max(0, x))
  return k * k * (3 - 2 * k)
}

/** Where a walker is at `t` into its round, looping: floor (fractional while riding), spot, pose. */
export function office3dWalkerAt(
  round: Office3dRound,
  t: number
): {
  floor: number
  at: Office3dPoint
  heading: Office3dPoint | null
  pose: Office3dWalkPose
  blink: number
} {
  // Why a non-finite total plays once: the traffic's plans run on the clock and never loop.
  const tt = !Number.isFinite(round.total)
    ? t
    : round.total > 0
      ? ((t % round.total) + round.total) % round.total
      : 0
  const s = round.steps.find((x) => tt >= x.start && tt < x.start + x.dur) ?? round.steps.at(-1)
  if (!s) {
    return { floor: round.cab.home, at: [0, 0], heading: null, pose: 'idle', blink: 1 }
  }
  const k = s.dur > 0 ? (tt - s.start) / s.dur : 1
  if (s.kind === 'walk') {
    const p = polyAt(s.pts, s.cum, ease(k) * s.cum.at(-1)!)
    // Why fractional: a stair walk's height is a floor between two, as a ride's is.
    const up = s.climb ? s.climb[0] + (s.climb[1] - s.climb[0]) * ease(k) : 0
    return { floor: s.floor + up, at: p.at, heading: p.heading, pose: 'walk', blink: 1 }
  }
  if (s.kind === 'ride') {
    return {
      floor: office3dCabFloorAt(round.cab, tt),
      at: s.at ?? OFFICE3D_LIFT,
      heading: [1, 0],
      pose: 'idle',
      blink: 1
    }
  }
  if (s.kind === 'jump') {
    const end = k < 0.5 ? s.from : s.to
    return {
      floor: end.floor,
      at: end.at,
      heading: null,
      pose: 'idle',
      blink: Math.max(0.02, Math.abs(1 - 2 * k))
    }
  }
  const heading: Office3dPoint | null = s.face ? [s.face[0] - s.at[0], s.face[1] - s.at[1]] : null
  return { floor: s.floor, at: s.at, heading, pose: s.pose, blink: 1 }
}

/**
 * A member coming to its desk (`arriving`) or going from it: through its own floor's lift door,
 * not the cab, so a newcomer never waits behind the lead's round. Direct is a blink at the desk.
 */
export function office3dCommuteOf(args: {
  layout: Office3dLayout
  key: string
  arriving: boolean
  pace: string | undefined
}): Office3dRound | null {
  const { speed, jump } = dioramaPaceOf(args.pace)
  const floor = args.layout.floors.findIndex((f) => f.seats.some((s) => s.key === args.key))
  const seat = args.layout.floors[floor]?.seats.find((s) => s.key === args.key)
  if (!seat) {
    return null
  }
  const desk: Office3dPoint = [seat.x, office3dStandBehind(seat)[1] - 0.35]
  const cab = office3dCab(floor)
  if (jump) {
    const at = { floor, at: desk }
    return {
      steps: [{ kind: 'jump', from: at, to: at, start: 0, dur: JUMP / 2 }],
      total: JUMP / 2,
      cab
    }
  }
  const route: Office3dPoint[] = [
    OFFICE3D_LIFT,
    DOOR,
    [1.3, OFFICE3D_AISLE_Z],
    [seat.x, OFFICE3D_AISLE_Z],
    desk
  ]
  const pts = args.arriving ? route : route.toReversed()
  const cum = polyLengths(pts)
  const dur = cum.at(-1)! / (WALK * speed)
  return { steps: [{ kind: 'walk', floor, pts, cum, start: 0, dur }], total: dur, cab }
}

import { polyLengths } from './team-diorama-nav'
import { bookOffice3dCab, office3dCabBusyFor, type Office3dCab } from './team-office3d-elevator'
import {
  OFFICE3D_AISLE_Z,
  OFFICE3D_CALL,
  OFFICE3D_CALL_PANEL,
  OFFICE3D_DOOR_Z,
  OFFICE3D_LIFT,
  OFFICE3D_PITCH,
  type Office3dPoint
} from './team-office3d-layout'
import type { TeamSceneStewardMove } from './team-scene-types'

// Why one builder: the lead and the steward ride the building's one lift and share its call-panel
// line, so both lay out their trips with the same walk, wait, press and ride (ORCA-1692).

/** `call`: pressing the lift's call button, which lights while it does. */
/** `sit` and `stand`: a member in a room or the lead's office; `gone`: out of the building. */
export type Office3dWalkPose =
  | 'walk'
  | 'talk'
  | 'give'
  | 'idle'
  | 'desk'
  | 'call'
  | 'sit'
  | 'stand'
  | 'gone'

/** `floor` is an index into the layout's floors; a ride's height comes from the cab. */
export type Office3dStep =
  | {
      kind: 'walk'
      floor: number
      pts: Office3dPoint[]
      cum: number[]
      start: number
      dur: number
      /** Floors above `floor` at its start and end, for a stair; level without it. */
      climb?: [number, number]
    }
  | {
      kind: 'hold'
      floor: number
      at: Office3dPoint
      pose: Exclude<Office3dWalkPose, 'walk'>
      face: Office3dPoint | null
      start: number
      dur: number
      note?: Office3dHoldNote
    }
  /** `at` is the rider's own spot in the cab; riders stand side by side, never in one another. */
  | { kind: 'ride'; start: number; dur: number; at?: Office3dPoint }
  | {
      kind: 'jump'
      from: { floor: number; at: Office3dPoint }
      to: { floor: number; at: Office3dPoint }
      start: number
      dur: number
    }

export type Office3dRound = { steps: Office3dStep[]; total: number; cab: Office3dCab }

/** Who a hold is for and why: the member visited, the real event, and the steward's move. */
export type Office3dHoldNote = {
  key: string
  reason: 'joined' | 'ciRed' | 'asked' | 'stewarded'
  move?: TeamSceneStewardMove
}

/** Walking speed, the call press, and a Direct jump: one pace for every figure in the building. */
export const OFFICE3D_WALK = 1.9
const WALK = OFFICE3D_WALK
export const OFFICE3D_PRESS = 0.6
const PRESS = OFFICE3D_PRESS
export const OFFICE3D_JUMP = 1.6
const JUMP = OFFICE3D_JUMP
/** Just outside each floor's lift door, where riders step out. */
export const OFFICE3D_EXIT: Office3dPoint = [0.9, OFFICE3D_DOOR_Z]
const DOOR = OFFICE3D_EXIT

/** How a trip leaves a place of its own (the lead's desk): the way out to the aisle, and what it
 * does while the cab still serves riders booked first. */
export type Office3dTripExit = {
  at: () => boolean
  path: Office3dPoint[]
  wait: Exclude<Office3dWalkPose, 'walk'>
}

/** A trip under construction from `floor`/`at` at `start`, on `cab`, at `speed`. */
export function office3dTripOf(args: {
  floor: number
  at: Office3dPoint
  start: number
  cab: Office3dCab
  speed: number
  jump: boolean
  queued?: (floor: number, t: number) => number
  exit?: Office3dTripExit
}) {
  const { cab, speed, jump } = args
  const steps: Office3dStep[] = []
  let t = args.start
  let floor = args.floor
  let here = args.at
  const push = (step: Office3dStep) => {
    steps.push(step)
    t += step.dur
  }
  const walk = (...to: Office3dPoint[]) => {
    const pts = [here, ...to]
    const cum = polyLengths(pts)
    push({
      kind: 'walk',
      floor,
      pts,
      cum,
      start: t,
      dur: Math.max(0.2, cum.at(-1)! / (WALK * speed))
    })
    here = to.at(-1)!
  }
  /** A walk that climbs from `from` to `to` floors above `floor`, as up or down a stair. */
  const climb = (from: number, to: number, ...pts: Office3dPoint[]) => {
    const path = [here, ...pts]
    const cum = polyLengths(path)
    // Why the rise counted: timed by its floor plan alone, a storey's stair took 0.4 s at fast pace.
    const length = Math.hypot(cum.at(-1)!, (to - from) * OFFICE3D_PITCH)
    const dur = Math.max(0.2, length / (WALK * speed))
    push({ kind: 'walk', floor, pts: path, cum, start: t, dur, climb: [from, to] })
    here = pts.at(-1)!
  }
  const hold = (
    pose: Exclude<Office3dWalkPose, 'walk'>,
    dur: number,
    face: Office3dPoint | null,
    note?: Office3dHoldNote
  ) => push({ kind: 'hold', floor, at: here, pose, face, start: t, dur, ...(note ? { note } : {}) })
  const jumpTo = (toFloor: number, stand: Office3dPoint) => {
    push({
      kind: 'jump',
      from: { floor, at: here },
      to: { floor: toFloor, at: stand },
      start: t,
      dur: JUMP
    })
    floor = toFloor
    here = stand
  }
  /** Walks to `stand` on `toFloor`, through the call panel and the cab when it is another floor. */
  const goTo = (toFloor: number, stand: Office3dPoint) => {
    if (jump) {
      jumpTo(toFloor, stand)
      return
    }
    const fromHome = args.exit?.at() ?? false
    const out = fromHome ? args.exit!.path : []
    if (toFloor !== floor) {
      // Why stay put: while the cab serves riders booked first, a rider stood frozen at its door
      // (ORCA-1336); it keeps working, or talking, and sets out to press the call as the cab frees.
      const toPanel = polyLengths([
        here,
        ...out,
        [(out.at(-1) ?? here)[0], OFFICE3D_AISLE_Z],
        [1.2, OFFICE3D_AISLE_Z],
        OFFICE3D_CALL
      ]).at(-1)!
      const ready = t + toPanel / (WALK * speed) + PRESS / speed
      const busy = office3dCabBusyFor(cab, floor, toFloor, ready, speed)
      if (busy > 0) {
        const last = steps.findLast((s) => s.kind === 'hold')
        hold(
          fromHome ? args.exit!.wait : 'talk',
          busy,
          !fromHome && last?.kind === 'hold' ? last.face : null
        )
      }
    }
    if (out.length > 0) {
      walk(...out)
    }
    if (toFloor !== floor) {
      // Its place in the line: the first presses the panel, the next wait behind, never in one.
      const place = args.queued?.(floor, t) ?? 0
      const spot: Office3dPoint = [OFFICE3D_CALL[0] + 1.2 * place, OFFICE3D_CALL[1]]
      walk([here[0], OFFICE3D_AISLE_Z], [1.2 + 1.2 * place, OFFICE3D_AISLE_Z], spot)
      // Why its walk in is booked: the doors must not shut while it is still stepping in.
      const walkIn = Math.max(
        0.2,
        Math.hypot(spot[0] - OFFICE3D_LIFT[0], spot[1] - OFFICE3D_LIFT[1]) / (WALK * speed)
      )
      // It presses the call button first; the cab answers only once it has.
      hold(place === 0 ? 'call' : 'idle', PRESS / speed, OFFICE3D_CALL_PANEL)
      const booked = bookOffice3dCab(cab, floor, toFloor, t, speed, 1, walkIn)
      // It waits at the panel until the cab is here and its doors are fully open (ORCA-1374).
      hold('idle', booked.board - t, OFFICE3D_CALL_PANEL)
      walk(OFFICE3D_LIFT)
      hold('idle', booked.depart - t, null)
      push({ kind: 'ride', start: t, dur: booked.arrive - t })
      floor = toFloor
      hold('idle', booked.out - t, null)
      walk(DOOR)
    }
    walk([here[0], OFFICE3D_AISLE_Z], [stand[0], OFFICE3D_AISLE_Z], stand)
  }
  return {
    steps,
    push,
    walk,
    climb,
    hold,
    jumpTo,
    goTo,
    /** Where a stair walk leaves it: the floor its next steps are on. */
    onFloor: (f: number) => {
      floor = f
    },
    now: () => t,
    floor: () => floor,
    here: () => here
  }
}

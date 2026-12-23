import { TEAM_STEWARD_NAME } from '../team-panel-steward'
import type { TeamSceneBody, TeamSceneWorld } from './team-scene-director'
import {
  ELEVATOR_X,
  teamSceneAtDoor,
  teamSceneBoard,
  teamSceneElevatorOf
} from './team-scene-elevator'
import { teamSceneArrived as near } from './team-scene-motion'
import type {
  TeamSceneEvent,
  TeamSceneGesture,
  TeamSceneInput,
  TeamSceneSpot,
  TeamSceneStewardMove
} from './team-scene-types'

// The Orca steward (ORCA-1242) keeps a post at the back left while the team has one (ORCA-1692):
// it walks down to the moved member's shoulder, shows the raise or lower with its reason, and
// walks back, so the owner sees one named figure come and go rather than one pop out of nowhere.

const KEY = 'steward'
// Why back left: the lead and the advisor hold the right, and the first desk starts past it.
export const STEWARD_POST: TeamSceneSpot = { x: 0.05, depth: 0.08 }
const TELL_SECONDS = 3.2
// Why a few: moves ride a 30 s poll, so an older one waiting longer is no longer news.
const QUEUE_MAX = 3
// Why quicker than the advisor: it crosses half the stage, and the card has already changed.
const SPEED_PX = 96
const SETTLED = 0.02

type Call = { key: string; move: TeamSceneStewardMove }

/** `down`: along the post's column to the member's row; `over`: along the row to its shoulder. */
export type TeamSceneStewardVisit = {
  stage: 'post' | 'down' | 'over' | 'tell' | 'back' | 'up'
  queue: Call[]
  call: Call | null
  at: number
  /** The row it walked down to, kept for the way back if the member leaves meanwhile. */
  row: number
  /** On the building's lead floor: telling the moves the building gave it, until back at its post. */
  home?: true
}

export const createStewardVisit = (): TeamSceneStewardVisit => ({
  stage: 'post',
  queue: [],
  call: null,
  at: 0,
  row: STEWARD_POST.depth
})

// Why kept beside the world: a new visit must not take again what this floor has already told,
// and the building sets out on its next call only once this floor's own are told.
const tookOf = new WeakMap<TeamSceneWorld, string>()
const homeDone = new WeakSet<TeamSceneWorld>()

/** Whether the lead floor's steward told the moves the building gave it since the last call. */
export const drainTeamSceneStewardHome = (world: TeamSceneWorld): boolean => homeDone.delete(world)

function endHomeRound(world: TeamSceneWorld): void {
  if (world.stewardVisit.home) {
    delete world.stewardVisit.home
    homeDone.add(world)
  }
}

/** Stands it at its post while the team has a steward, and queues a visit for each move. */
export function applyStewardInput(
  world: TeamSceneWorld,
  input: StewardInput,
  events: TeamSceneEvent[],
  make: (spot: TeamSceneSpot) => TeamSceneBody
): void {
  syncStewardBody(world, input, make)
  const visit = world.stewardVisit
  const { queue } = visit
  // Why a guest floor queues nothing itself: it tells only what the ride brought (review F1, F2).
  if (input.leadless) {
    if (!input.steward) {
      queue.length = 0
    }
    return
  }
  // Why the building's lead floor too: its list orders this floor's moves with the rides (F2).
  if (input.stewardTells) {
    const took = JSON.stringify(input.stewardTells)
    if (tookOf.get(world) !== took && input.stewardTells.length > 0) {
      visit.queue = input.stewardTells.map(({ key, move }) => ({ key, move }))
      visit.home = true
    } else if (input.stewardTells.length === 0) {
      // Why dropped with no done: the list moved on (told unseen, or its limit), and a floor drawn
      // again later would tell those moves long after they happened (review F2).
      visit.queue = []
      delete visit.home
    }
    tookOf.set(world, took)
    return
  }
  for (const event of events) {
    if (event.kind === 'stewarded') {
      queue.push({ key: event.key, move: event.move })
    }
  }
  queue.splice(0, Math.max(0, queue.length - QUEUE_MAX))
}

type StewardInput = Pick<
  TeamSceneInput,
  'steward' | 'stewardEnters' | 'stewardLeaves' | 'leadless' | 'stewardTells'
>

/**
 * Stands it at its post while the team has a steward; out of a visit, takes it off otherwise. In
 * the building it comes in by the elevator, to its post or, on another floor, to its member.
 */
function syncStewardBody(
  world: TeamSceneWorld,
  input: StewardInput,
  make: (spot: TeamSceneSpot) => TeamSceneBody
): void {
  let body = world.bodies.get(KEY)
  if (input.steward && !body) {
    const door = { x: ELEVATOR_X, depth: STEWARD_POST.depth }
    body = {
      ...make(input.stewardEnters ? door : STEWARD_POST),
      name: TEAM_STEWARD_NAME
    }
    body.speed = SPEED_PX
    world.bodies.set(KEY, body)
    world.stewardVisit = {
      ...createStewardVisit(),
      queue: input.leadless
        ? (input.stewardTells ?? []).map(({ key, move }) => ({ key, move }))
        : world.stewardVisit.queue
    }
    if (input.stewardEnters && !input.leadless) {
      body.target = STEWARD_POST
      world.stewardVisit.stage = 'up'
    }
  } else if (!input.steward && body && world.stewardVisit.stage === 'post' && !body.leaving) {
    world.bodies.delete(KEY)
    return
  }
  if (body) {
    const visit = world.stewardVisit
    // Why put back: called away to another floor mid-call, it tells this member once back (ORCA-1692).
    if (
      input.stewardLeaves &&
      !body.leaving &&
      !input.leadless &&
      !input.stewardTells &&
      visit.call &&
      visit.stage !== 'back'
    ) {
      visit.queue.unshift(visit.call)
      Object.assign(visit, { stage: 'post', call: null })
    }
    // Why kept on a guest floor: having told its member, it walks out whatever the input says.
    body.leaving = input.stewardLeaves ?? (input.leadless ? body.leaving : undefined)
  }
}

/** Walks it into the elevator and off the floor; the building then carries it. */
function stepStewardLeaving(world: TeamSceneWorld, body: TeamSceneBody): void {
  body.target = teamSceneElevatorOf(body)
  if (teamSceneAtDoor(body)) {
    world.bodies.delete(KEY)
    // Why the building's floors drop theirs: the building's list keeps every call (review F2).
    const kept = world.last?.leadless || world.last?.stewardTells ? [] : world.stewardVisit.queue
    endHomeRound(world)
    world.stewardVisit = { ...createStewardVisit(), queue: kept }
    teamSceneBoard(world, 'steward')
  }
}

// Why in front, half a body aside: from the back aisle or a gap beside the desk, the member hid
// it wherever the row is tight, and how tight depends on the style's figure.
const ASIDE_PX = 18
const FRONT_DEPTH = 0.2
function shoulderOf(world: TeamSceneWorld, seat: TeamSceneSpot, width: number): TeamSceneSpot {
  const side = (world.bodies.get('lead')?.x ?? 0) > seat.x ? -1 : 1
  return { x: seat.x + (side * ASIDE_PX) / width, depth: Math.min(1, seat.depth + FRONT_DEPTH) }
}

const settled = (body: TeamSceneBody, width: number): boolean =>
  near(body, width) && Math.abs(body.depth - body.target.depth) < SETTLED

/** Reduced motion: it stands at its post, and no visit waits to show. */
export function endStewardVisit(world: TeamSceneWorld): void {
  const body = world.bodies.get(KEY)
  if (body) {
    Object.assign(body, { x: STEWARD_POST.x, depth: STEWARD_POST.depth, v: 0 })
    body.target = STEWARD_POST
  }
  endHomeRound(world)
  world.stewardVisit = createStewardVisit()
}

function turnBack(world: TeamSceneWorld, body: TeamSceneBody): void {
  if (world.last?.leadless) {
    // No post on a guest floor: it rides back to the lead's.
    Object.assign(world.stewardVisit, { stage: 'post', call: null })
    body.leaving = world.stewardVisit.queue.length === 0 ? true : undefined
    return
  }
  body.target = { x: STEWARD_POST.x, depth: world.stewardVisit.row }
  Object.assign(world.stewardVisit, { stage: 'back', call: null })
}

export function stepStewardVisit(world: TeamSceneWorld, width: number): void {
  const visit = world.stewardVisit
  const body = world.bodies.get(KEY)
  // Why the lead's floor keeps its calls while the steward is away: they wait for its return.
  const guest = world.last?.leadless === true
  if (!body) {
    return
  }
  if (body.leaving) {
    stepStewardLeaving(world, body)
    return
  }
  const seat = visit.call && world.bodies.get(visit.call.key)
  const gone = !seat || seat.plan.kind === 'leave'
  if (visit.stage === 'post') {
    const call = visit.queue.shift()
    const at = call && world.bodies.get(call.key)
    if (!call) {
      endHomeRound(world)
    }
    if (guest && !(call && at)) {
      body.leaving = true
    } else if (guest && call) {
      Object.assign(visit, { stage: 'over', call })
    } else if (call && at) {
      const row = shoulderOf(world, at.home, width).depth
      body.target = { x: STEWARD_POST.x, depth: row }
      Object.assign(visit, { stage: 'down', call, row })
    }
  } else if ((visit.stage === 'down' || visit.stage === 'over') && gone) {
    turnBack(world, body)
  } else if (visit.stage === 'down' && settled(body, width)) {
    visit.stage = 'over'
  } else if (visit.stage === 'over' && seat) {
    body.target = shoulderOf(world, seat.home, width)
    // Why the depth too: stepping in front, it would speak while still behind the member.
    if (settled(body, width)) {
      Object.assign(visit, { stage: 'tell', at: world.t })
    }
  } else if (visit.stage === 'tell') {
    if (seat) {
      body.facing = seat.x < body.x ? -1 : 1
    }
    if (gone || world.t - visit.at >= TELL_SECONDS) {
      turnBack(world, body)
    }
  } else if (visit.stage === 'back' && settled(body, width)) {
    body.target = STEWARD_POST
    visit.stage = 'up'
  } else if (visit.stage === 'up' && settled(body, width)) {
    body.facing = 1
    visit.stage = 'post'
    syncStewardBody(world, world.last ?? {}, () => body)
  }
}

/** The member it stands by and its move, while it says why; null otherwise. */
export const stewardSaysOf = (world: TeamSceneWorld): Call | null =>
  world.stewardVisit.stage === 'tell' ? world.stewardVisit.call : null

export const stewardGestureOf = (world: TeamSceneWorld): TeamSceneGesture | null => {
  const said = stewardSaysOf(world)
  return said ? (said.move.lift === 'raise' ? 'raised' : 'lowered') : null
}

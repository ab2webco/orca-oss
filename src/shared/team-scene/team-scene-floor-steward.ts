import type { TeamMemberCard } from '../team-panel-model-types'
import type { TeamSceneFloor } from './team-scene-floors'
import type { TeamSceneLeg } from './team-scene-ride-legs'
import type { TeamSceneInput } from './team-scene-types'

/** Where the steward stands on one floor of the building, from its trip (ORCA-1692). */
export type TeamSceneStewardOn = 'here' | 'enters' | 'leaves' | 'gone'

/**
 * The building has one steward: at its post on the lead's floor, and on another floor only while
 * its trip has it there, so no floor draws a second one.
 */
export function teamSceneStewardOn(floor: TeamSceneFloor, leg: TeamSceneLeg): TeamSceneStewardOn {
  if (leg.stage === 'home') {
    return floor.lead ? (leg.returned ? 'enters' : 'here') : 'gone'
  }
  if (floor.lead) {
    return leg.stage === 'out' ? 'leaves' : 'gone'
  }
  if (floor.key !== leg.away) {
    return 'gone'
  }
  return leg.stage === 'there' ? 'enters' : leg.stage === 'back' ? 'leaves' : 'gone'
}

/** The steward's part of one floor's input: whether it stands here, comes in or walks out. */
export function teamSceneFloorStewardOf(
  team: boolean,
  on: TeamSceneStewardOn
): Pick<TeamSceneInput, 'steward' | 'stewardEnters' | 'stewardLeaves'> {
  if (!team || on === 'gone') {
    return {}
  }
  return {
    steward: true,
    ...(on === 'enters' ? { stewardEnters: true as const } : {}),
    ...(on === 'leaves' ? { stewardLeaves: true as const } : {})
  }
}

const moveAtOf = (member: TeamMemberCard): number | null =>
  member.steward?.steps.findLast((one) => one.applied && one.lift !== 'same')?.at ?? null

/** A member on another floor the steward rides to. */
export type TeamSceneStewardCall = { floor: string; member: string }

/**
 * The members on other floors the steward just moved, oldest move first, which it rides to.
 * `seen` keeps each pane's last move, and a pane's first read replays none.
 */
export function teamSceneStewardedFloorsOf(
  floors: readonly TeamSceneFloor[],
  seen: Map<string, number | null>
): TeamSceneStewardCall[] {
  const moved: (TeamSceneStewardCall & { at: number })[] = []
  for (const floor of floors) {
    for (const member of floor.members) {
      const at = moveAtOf(member)
      const known = seen.has(member.paneKey)
      if (
        known &&
        at !== null &&
        at !== seen.get(member.paneKey) &&
        !floor.lead &&
        floor.reachable
      ) {
        moved.push({ floor: floor.key, member: member.paneKey, at })
      }
      seen.set(member.paneKey, at)
    }
  }
  return [...moved].sort((a, b) => a.at - b.at).map(({ floor, member }) => ({ floor, member }))
}

// Why a few: moves ride a 30 s poll, so an older one waiting longer is no longer news; the 3D
// Office keeps as many (review F3).
const CALLS_WAITING_MAX = 3

/** The ride the steward is on or set out for, and the calls waiting behind it. */
export type TeamSceneStewardCalls = {
  ride: TeamSceneStewardCall | null
  waiting: TeamSceneStewardCall[]
}

/**
 * The calls after a read: `moved` queue behind the ride, at most three waiting, the oldest dropped.
 * The next sets out only once the steward is `home` with no ride; one whose member is no longer on
 * a reachable guest floor is dropped, never kept for a later visit.
 */
export function teamSceneStewardCallsAfter(
  calls: TeamSceneStewardCalls,
  moved: readonly TeamSceneStewardCall[],
  floors: readonly TeamSceneFloor[],
  home: boolean
): TeamSceneStewardCalls {
  const waiting = [...calls.waiting, ...moved].slice(-CALLS_WAITING_MAX)
  if (calls.ride || !home) {
    return { ride: calls.ride, waiting }
  }
  const open = (call: TeamSceneStewardCall) =>
    floors.some(
      (f) =>
        f.key === call.floor &&
        f.reachable &&
        !f.lead &&
        f.members.some((m) => m.paneKey === call.member)
    )
  const next = waiting.findIndex(open)
  return next === -1
    ? { ride: null, waiting: [] }
    : { ride: waiting[next]!, waiting: waiting.slice(next + 1) }
}

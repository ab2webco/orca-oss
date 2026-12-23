import type { TeamSceneFloor } from './team-scene-floors'
import type { TeamSceneLeg } from './team-scene-ride-legs'
import { teamSceneStewardMoveOf } from './team-scene-input'
import type { TeamSceneInput, TeamSceneStewardMove } from './team-scene-types'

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

/** One move the steward tells on a ride: the member and what it changed. */
export type TeamSceneStewardTell = { member: string; move: TeamSceneStewardMove }

/** One ride's call: a guest floor and the moves there it tells, the latest per member. */
export type TeamSceneStewardCall = { floor: string; tells: TeamSceneStewardTell[] }

/**
 * The floors the steward just moved members on, its own among them, one call per floor, the floor
 * with the oldest move first. `seen` keeps each pane's last move, and a pane's first read replays
 * none.
 */
export function teamSceneStewardedFloorsOf(
  floors: readonly TeamSceneFloor[],
  seen: Map<string, number | null>
): TeamSceneStewardCall[] {
  const moved: (TeamSceneStewardCall & { at: number })[] = []
  for (const floor of floors) {
    const tells: TeamSceneStewardTell[] = []
    for (const member of floor.members) {
      const move = teamSceneStewardMoveOf(member)
      const at = move?.at ?? null
      const known = seen.has(member.paneKey)
      if (known && move && at !== seen.get(member.paneKey) && floor.reachable) {
        tells.push({ member: member.paneKey, move })
      }
      seen.set(member.paneKey, at)
    }
    if (tells.length > 0) {
      moved.push({ floor: floor.key, tells, at: Math.min(...tells.map((t) => t.move.at)) })
    }
  }
  return [...moved].sort((a, b) => a.at - b.at).map(({ floor, tells }) => ({ floor, tells }))
}

// Why a few: moves ride a 30 s poll, so an older one waiting longer is no longer news; the 3D
// Office keeps as many (review F3).
const CALLS_WAITING_MAX = 3

/**
 * The call the steward is on or set out for, and the calls waiting behind it. A call for the lead's
 * own floor is told there, with no ride; `home` marks that the last one taken was such a call.
 */
export type TeamSceneStewardCalls = {
  ride: TeamSceneStewardCall | null
  waiting: TeamSceneStewardCall[]
  home?: true
}

const mergedInto = (
  waiting: readonly TeamSceneStewardCall[],
  call: TeamSceneStewardCall
): TeamSceneStewardCall[] => {
  const same = waiting.find((one) => one.floor === call.floor)
  if (!same) {
    return [...waiting, call]
  }
  const fresh = new Set(call.tells.map((t) => t.member))
  const tells = [...same.tells.filter((t) => !fresh.has(t.member)), ...call.tells]
  return waiting.map((one) => (one === same ? { floor: one.floor, tells } : one))
}

/**
 * The calls after a read: `moved` merge into the waiting call for their floor or queue behind it,
 * at most three floors waiting, the oldest dropped. The next is taken only once the steward is
 * `home` with no call under way, telling only its members still on that reachable floor; a call
 * with none left is dropped, never kept for a later visit. Back home, it tells its own floor's
 * moves first; after those, a waiting guest call goes before any newer ones there (review F2).
 */
export function teamSceneStewardCallsAfter(
  calls: TeamSceneStewardCalls,
  moved: readonly TeamSceneStewardCall[],
  floors: readonly TeamSceneFloor[],
  home: boolean
): TeamSceneStewardCalls {
  const waiting = moved.reduce(mergedInto, calls.waiting).slice(-CALLS_WAITING_MAX)
  if (calls.ride || !home) {
    return { ...calls, waiting }
  }
  const lead = floors.find((f) => f.lead)?.key
  const openOf = (call: TeamSceneStewardCall): TeamSceneStewardCall => {
    const floor = floors.find((f) => f.key === call.floor && f.reachable)
    const here = new Set(floor?.members.map((m) => m.paneKey))
    return { floor: call.floor, tells: call.tells.filter((t) => here.has(t.member)) }
  }
  const open = waiting.map(openOf)
  const guest = open.findIndex((call) => call.floor !== lead && call.tells.length > 0)
  const own = open.findIndex((call) => call.floor === lead && call.tells.length > 0)
  const next = own !== -1 && !(calls.home && guest !== -1) ? own : guest
  if (next === -1) {
    return { ride: null, waiting: [] }
  }
  return {
    ride: open[next]!,
    waiting: waiting.filter((_, i) => i !== next && open[i]!.tells.length > 0),
    ...(next === own ? { home: true as const } : {})
  }
}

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

/**
 * The member on another floor the steward just moved, which it rides to; null when none.
 * `seen` keeps each pane's last move, and a pane's first read replays none.
 */
export function teamSceneStewardedFloorOf(
  floors: readonly TeamSceneFloor[],
  seen: Map<string, number | null>
): { floor: string; member: string } | null {
  let moved: { floor: string; member: string } | null = null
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
        moved = { floor: floor.key, member: member.paneKey }
      }
      seen.set(member.paneKey, at)
    }
  }
  return moved
}

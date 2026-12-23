import type { TeamHost, TeamMemberCard } from '../team-panel-model-types'
import {
  applyTeamSceneInput,
  createTeamSceneWorld,
  stepTeamScene,
  type TeamSceneWorld
} from './team-scene-director'
import { drainTeamSceneBoarded } from './team-scene-elevator'
import {
  teamSceneStewardCallsAfter,
  teamSceneStewardedFloorsOf,
  type TeamSceneStewardCalls,
  type TeamSceneStewardTell
} from './team-scene-floor-steward'
import { teamSceneFloorInputOf, teamSceneFloorsOf } from './team-scene-floors'
import {
  RIDE_BOARD_LIMIT_SECONDS,
  RIDE_TRAVEL_SECONDS,
  teamSceneLegAfter,
  type TeamSceneLeg
} from './team-scene-ride-legs'
import { stewardSaysOf } from './team-scene-steward-visit'

// The 2D building's steward with the real director on every floor and the real call list, as
// TeamSceneBuilding and its hooks drive them, stepped by a fixed clock (ORCA-1692 review).
const DT = 1 / 30
const WIDTH = 640
const OFFICE = { rowSize: 5, workSeated: true, firstX: 0.16, rowGrows: true }

export const LOCAL: TeamHost = { kind: 'local' }
export const remoteHost = (name: string): TeamHost => ({
  kind: 'remote',
  name,
  environmentId: `env-${name}`,
  reachable: true
})
const lead = { host: LOCAL, name: 'Lead', status: 'working', condition: 'working' }

/** A member whose steward last raised or lowered its pick at `at`. */
export const stewardedCard = (paneKey: string, host: TeamHost, at: number) =>
  ({
    paneKey,
    host,
    steward: {
      steps: [{ at, applied: true, lift: at % 2 ? 'raise' : 'lower', to: 'Opus', moment: 'edit' }]
    }
  }) as unknown as TeamMemberCard

export type BuildingTell = { floor: string; key: string; at: number; ride: number | null }
export type BuildingRun = {
  read: (members: TeamMemberCard[]) => void
  run: (seconds: number) => void
  tells: BuildingTell[]
  /** Each ride the steward took: its floor, the moves it set out to tell, and how many it told. */
  rides: { floor: string; called: string[]; told: number }[]
}

export function createBuildingRun(first: TeamMemberCard[]): BuildingRun {
  let members = first
  let floors = teamSceneFloorsOf({ lead, members, machines: null })
  const home = floors.find((f) => f.lead)!.key
  const seen = new Map<string, number | null>()
  let calls: TeamSceneStewardCalls = { ride: null, waiting: [] }
  let leg: TeamSceneLeg = { stage: 'home' }
  let now = 0
  const worlds = new Map<string, TeamSceneWorld>()
  const lastInput = new Map<string, string>()
  const saying = new Map<string, boolean>()
  const tells: BuildingTell[] = []
  const rides: BuildingRun['rides'] = []
  const model = () =>
    ({ lead, advisor: null, members, machines: null }) as unknown as Parameters<
      typeof teamSceneFloorInputOf
    >[0]
  // Why loose: the same harness runs against the call list before its calls carried their moves.
  const rideWant = () => {
    const ride = calls.ride as unknown as Record<string, never> | null
    if (!ride) {
      return null
    }
    const tellsOf = ride.tells as unknown as TeamSceneStewardTell[] | undefined
    return { floor: ride.floor as string, member: tellsOf?.[0]?.member ?? ride.member, tellsOf }
  }
  const advance = (boarded: boolean, done = false) => {
    const want = rideWant()
    const next = teamSceneLegAfter(leg, {
      want: done ? null : want && { floor: want.floor, member: want.member },
      now,
      home,
      boarded
    })
    if (next.stage === 'out' && leg.stage === 'home' && want) {
      rides.push({
        floor: want.floor,
        called: want.tellsOf?.map((t) => `${t.member}@${t.move.at}`) ?? [],
        told: 0
      })
    }
    leg = next
  }
  const updateCalls = () => {
    calls = teamSceneStewardCallsAfter(
      calls,
      teamSceneStewardedFloorsOf(floors, seen),
      floors,
      leg.stage === 'home'
    )
  }
  const applyFloors = () => {
    for (const floor of floors) {
      const world = worlds.get(floor.key) ?? createTeamSceneWorld()
      worlds.set(floor.key, world)
      const input = teamSceneFloorInputOf(
        model(),
        floor,
        { lead: { stage: 'home' }, advisor: { stage: 'home' }, steward: leg },
        rideWant()?.tellsOf
      )
      const key = JSON.stringify(input)
      if (lastInput.get(floor.key) !== key) {
        lastInput.set(floor.key, key)
        applyTeamSceneInput(world, input, OFFICE)
      }
    }
  }
  const read = (next: TeamMemberCard[]) => {
    members = next
    floors = teamSceneFloorsOf({ lead, members, machines: null })
    updateCalls()
    advance(false)
    applyFloors()
  }
  seen.clear()
  teamSceneStewardedFloorsOf(floors, seen)
  applyFloors()
  const step = () => {
    now += DT
    for (const [key, world] of worlds) {
      stepTeamScene(world, DT, { width: WIDTH })
      const said = stewardSaysOf(world)
      if (said && !saying.get(key)) {
        const ride = key === home ? null : rides.length - 1
        tells.push({ floor: key, key: said.key, at: said.move.at, ride })
        if (ride !== null) {
          rides[ride]!.told += 1
        }
      }
      saying.set(key, said !== null)
      const boarded = drainTeamSceneBoarded(world).includes('steward')
      if (boarded && key === home && leg.stage === 'out') {
        advance(true)
      } else if (boarded && leg.stage === 'there' && key === leg.away) {
        calls = { ...calls, ride: null }
        // Why twice: the hook steps a rider done on its far floor on through boarding at once.
        advance(true, true)
        advance(true, true)
      }
    }
    const waited = leg.stage !== 'home' && 'at' in leg ? now - leg.at : 0
    const byClock =
      ((leg.stage === 'travel' || leg.stage === 'return') && waited >= RIDE_TRAVEL_SECONDS) ||
      ((leg.stage === 'out' || leg.stage === 'back') && waited >= RIDE_BOARD_LIMIT_SECONDS)
    if (byClock) {
      advance(false)
    }
    updateCalls()
    advance(false)
    applyFloors()
  }
  return {
    read,
    run: (seconds) => {
      for (let t = 0; t < seconds; t += DT) {
        step()
      }
    },
    tells,
    rides
  }
}

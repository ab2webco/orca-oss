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
import { drainTeamSceneStewardHome, stewardSaysOf } from './team-scene-steward-visit'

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

/** One move told: on which floor, by which ride (null on the lead's floor), and when. */
export type BuildingTell = {
  floor: string
  key: string
  at: number
  ride: number | null
  when: number
}
export type BuildingRun = {
  read: (members: TeamMemberCard[]) => void
  run: (seconds: number) => void
  tells: BuildingTell[]
  /** Each ride the steward took: its floor, the moves it set out to tell, how many it told, when. */
  rides: { floor: string; called: string[]; told: number; at: number }[]
}

// Why each move: the building gives its own floor's call a limit for each move it tells.
const HOME_LIMIT_SECONDS = 40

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
  let homeSince = 0
  // Why only another floor's: the building tells its own floor's moves there, with no ride.
  const rideWant = () => {
    const ride = calls.ride
    if (!ride || ride.floor === home) {
      return null
    }
    const tellsOf: TeamSceneStewardTell[] = ride.tells
    return { floor: ride.floor, member: tellsOf[0]!.member, tellsOf }
  }
  const homeCall = () => calls.ride?.floor === home
  const afterHome = () => {
    calls = teamSceneStewardCallsAfter({ ...calls, ride: null }, [], floors, true)
    homeSince = now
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
        called: want.tellsOf.map((t) => `${t.member}@${t.move.at}`),
        told: 0,
        at: now
      })
    }
    leg = next
  }
  const updateCalls = () => {
    const was = calls.ride
    calls = teamSceneStewardCallsAfter(
      calls,
      teamSceneStewardedFloorsOf(floors, seen),
      floors,
      leg.stage === 'home'
    )
    if (calls.ride !== was) {
      homeSince = now
    }
  }
  const applyFloors = () => {
    for (const floor of floors) {
      const world = worlds.get(floor.key) ?? createTeamSceneWorld()
      worlds.set(floor.key, world)
      const input = teamSceneFloorInputOf(
        model(),
        floor,
        { lead: { stage: 'home' }, advisor: { stage: 'home' }, steward: leg },
        calls.ride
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
        tells.push({ floor: key, key: said.key, at: said.move.at, ride, when: now })
        if (ride !== null) {
          rides[ride]!.told += 1
        }
      }
      saying.set(key, said !== null)
      if (drainTeamSceneStewardHome(world) && key === home && homeCall()) {
        afterHome()
      }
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
    if (homeCall() && now - homeSince >= HOME_LIMIT_SECONDS * calls.ride!.tells.length) {
      afterHome()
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

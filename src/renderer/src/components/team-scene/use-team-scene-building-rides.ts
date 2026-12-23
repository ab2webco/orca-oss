import { useCallback, useEffect, useState } from 'react'
import {
  teamSceneRideOf,
  type TeamSceneFloor
} from '../../../../shared/team-scene/team-scene-floors'
import { useTeamSceneRideLegs } from './use-team-scene-ride-legs'
import { useTeamSceneStewardRide } from './use-team-scene-steward-ride'

/**
 * The building's one car shared by the lead, the advisor and the steward, with the steward's list
 * of calls: wired here as one so a test drives the same hooks the building does.
 */
export function useTeamSceneBuildingRides(args: {
  floors: readonly TeamSceneFloor[]
  advisorFloor: string | null
  reducedMotion: boolean
  hidden: ReadonlySet<string>
  /** The lead's floor is scrolled away or not mounted. */
  homeUnseen: boolean
}) {
  const { floors } = args
  const leadFloor = floors.find((floor) => floor.lead)?.key ?? ''
  const [stewardOut, setStewardOut] = useState(false)
  const steward = useTeamSceneStewardRide(floors, stewardOut, args.homeUnseen)
  // Why only another floor's: its own floor's moves it tells there, with no ride (review F2).
  const ride = steward.call && steward.call.floor !== leadFloor ? steward.call : null
  const { legs, onBoarded: boarded } = useTeamSceneRideLegs(
    {
      lead: teamSceneRideOf(floors),
      advisor: args.advisorFloor === null ? null : { floor: args.advisorFloor, member: null },
      steward: ride && { floor: ride.floor, member: ride.tells[0]!.member }
    },
    leadFloor,
    args.reducedMotion,
    args.hidden
  )
  const stewardStage = legs.steward.stage
  useEffect(() => setStewardOut(stewardStage !== 'home'), [stewardStage])
  const { done } = steward
  const onBoarded = useCallback(
    (rider: string) => {
      if (rider === 'steward' && stewardStage === 'there') {
        done()
      }
      boarded(rider)
    },
    [boarded, done, stewardStage]
  )
  return { leadFloor, steward, legs, onBoarded }
}

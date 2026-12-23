import { useCallback, useEffect, useRef, useState } from 'react'
import type { TeamSceneFloor } from '../../../../shared/team-scene/team-scene-floors'
import {
  teamSceneStewardCallsAfter,
  teamSceneStewardedFloorsOf,
  type TeamSceneStewardCall,
  type TeamSceneStewardCalls
} from '../../../../shared/team-scene/team-scene-floor-steward'

// Why a limit: a floor nobody draws never walks the steward back to the car, or to its post.
const STEWARD_RIDE_LIMIT_SECONDS = 40

const NONE: TeamSceneStewardCalls = { ride: null, waiting: [] }

/**
 * The call the steward is on: a ride to a member on another floor, or its own floor's moves told
 * there, one at a time and the next once it is home, until it boards back, is back at its post, or
 * the limit passes. A ride's limit counts only once it set out, since it may wait on the lead's
 * car; its own floor's, from the start, a limit for each move it tells. Its own floor's moves
 * count as told at once while that floor is not drawn, since no frame would tell them.
 */
export function useTeamSceneStewardRide(
  floors: readonly TeamSceneFloor[],
  travelling: boolean,
  /** The lead's floor is scrolled away or not mounted: nothing there draws the steward. */
  homeUnseen = false
): { call: TeamSceneStewardCall | null; done: () => void; homeDone: () => void } {
  const seen = useRef(new Map<string, number | null>())
  const [calls, setCalls] = useState(NONE)
  const floorsRef = useRef(floors)
  useEffect(() => {
    floorsRef.current = floors
    const moved = teamSceneStewardedFloorsOf(floors, seen.current)
    setCalls((old) => teamSceneStewardCallsAfter(old, moved, floors, !travelling))
  }, [floors, travelling])
  const call = calls.ride
  const home = Boolean(call && floors.find((f) => f.lead)?.key === call.floor)
  // Why the next at once: home all along, no change of the car wakes the list again.
  const afterHome = useCallback(
    (old: TeamSceneStewardCalls) =>
      old.ride?.floor === floorsRef.current.find((f) => f.lead)?.key
        ? teamSceneStewardCallsAfter({ ...old, ride: null }, [], floorsRef.current, true)
        : old,
    []
  )
  // Why as walksUnseen does for rides: an unseen floor never ends its round, and each of its moves
  // held the next guest ride for the whole limit (review F2).
  useEffect(() => {
    if (call && home && homeUnseen) {
      setCalls((old) => (old.ride === call ? afterHome(old) : old))
    }
  }, [call, home, homeUnseen, afterHome])
  useEffect(() => {
    if (!call || !(travelling || home)) {
      return
    }
    const timer = setTimeout(
      () =>
        setCalls((old) =>
          old.ride !== call ? old : home ? afterHome(old) : { ...old, ride: null }
        ),
      STEWARD_RIDE_LIMIT_SECONDS * 1000 * (home ? call.tells.length : 1)
    )
    return () => clearTimeout(timer)
  }, [call, travelling, home, afterHome])
  const done = useCallback(() => setCalls((old) => ({ ...old, ride: null })), [])
  const homeDone = useCallback(() => setCalls(afterHome), [afterHome])
  return { call, done, homeDone }
}

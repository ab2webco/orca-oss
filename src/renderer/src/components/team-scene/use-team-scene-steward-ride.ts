import { useCallback, useEffect, useRef, useState } from 'react'
import type { TeamSceneFloor } from '../../../../shared/team-scene/team-scene-floors'
import {
  teamSceneStewardCallsAfter,
  teamSceneStewardedFloorsOf,
  type TeamSceneStewardCall,
  type TeamSceneStewardCalls
} from '../../../../shared/team-scene/team-scene-floor-steward'

// Why a limit: a floor nobody draws never walks the steward back to the car.
const STEWARD_RIDE_LIMIT_SECONDS = 40

const NONE: TeamSceneStewardCalls = { ride: null, waiting: [] }

/**
 * The member on another floor the steward rides to for a move, one ride at a time and the next
 * once it is home, until it boards back or the limit passes; the limit counts only once it set
 * out, since it may wait on the lead's car.
 */
export function useTeamSceneStewardRide(
  floors: readonly TeamSceneFloor[],
  travelling: boolean
): { ride: TeamSceneStewardCall | null; done: () => void } {
  const seen = useRef(new Map<string, number | null>())
  const [calls, setCalls] = useState(NONE)
  useEffect(() => {
    const moved = teamSceneStewardedFloorsOf(floors, seen.current)
    setCalls((old) => teamSceneStewardCallsAfter(old, moved, floors, !travelling))
  }, [floors, travelling])
  const { ride } = calls
  useEffect(() => {
    if (!ride || !travelling) {
      return
    }
    const timer = setTimeout(
      () => setCalls((old) => ({ ...old, ride: null })),
      STEWARD_RIDE_LIMIT_SECONDS * 1000
    )
    return () => clearTimeout(timer)
  }, [ride, travelling])
  const done = useCallback(() => setCalls((old) => ({ ...old, ride: null })), [])
  return { ride, done }
}

import { useCallback, useEffect, useRef, useState } from 'react'
import type { TeamSceneFloor } from '../../../../shared/team-scene/team-scene-floors'
import { teamSceneStewardedFloorOf } from '../../../../shared/team-scene/team-scene-floor-steward'

// Why a limit: a floor nobody draws never walks the steward back to the car.
const STEWARD_RIDE_LIMIT_SECONDS = 40

/**
 * The member on another floor the steward rides to for its latest move, until it boards back or
 * the limit passes; the limit counts only once it set out, since it may wait on the lead's car.
 */
export function useTeamSceneStewardRide(
  floors: readonly TeamSceneFloor[],
  travelling: boolean
): { ride: { floor: string; member: string } | null; done: () => void } {
  const seen = useRef(new Map<string, number | null>())
  const [ride, setRide] = useState<{ floor: string; member: string } | null>(null)
  useEffect(() => {
    const moved = teamSceneStewardedFloorOf(floors, seen.current)
    if (moved !== null) {
      setRide((old) => old ?? moved)
    }
  }, [floors])
  useEffect(() => {
    if (!ride || !travelling) {
      return
    }
    const timer = setTimeout(() => setRide(null), STEWARD_RIDE_LIMIT_SECONDS * 1000)
    return () => clearTimeout(timer)
  }, [ride, travelling])
  const done = useCallback(() => setRide(null), [])
  return { ride, done }
}

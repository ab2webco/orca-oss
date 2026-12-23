import { useCallback, useLayoutEffect, useRef } from 'react'
import type { TeamSceneWorld } from '../../../../shared/team-scene/team-scene-director'
import { drainTeamSceneBoarded } from '../../../../shared/team-scene/team-scene-elevator'
import { drainTeamSceneStewardHome } from '../../../../shared/team-scene/team-scene-steward-visit'

/**
 * What a floor tells the building after each step: who stepped into the elevator, and, on the
 * lead's floor, that the steward told the moves the building gave it.
 */
export function useTeamSceneElevatorSignals(
  onBoarded: ((rider: string) => void) | undefined,
  onStewardHome: (() => void) | undefined
): (world: TeamSceneWorld) => void {
  const latest = useRef({ onBoarded, onStewardHome })
  // Why in a layout effect: render stays pure, and the latest callbacks are in place before paint.
  useLayoutEffect(() => {
    latest.current = { onBoarded, onStewardHome }
  })
  return useCallback((world: TeamSceneWorld) => {
    drainTeamSceneBoarded(world).forEach((rider) => latest.current.onBoarded?.(rider))
    if (drainTeamSceneStewardHome(world)) {
      latest.current.onStewardHome?.()
    }
  }, [])
}

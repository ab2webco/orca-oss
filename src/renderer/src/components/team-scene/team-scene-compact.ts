import { createContext, useContext } from 'react'
import { teamBuildingHeightOf, useTeamBuildingHeight } from './use-team-building-height'

/** Where the scene opens on the lead's Home, and its own kept height, apart from the old Team tab's. */
export type TeamSceneHomeHeight = { key: string; initial: number; min: number }

/** Set by the lead's Home: its scene opens as a short strip the person drags taller (ORCA-1652). */
export const TeamSceneHomeHeightContext = createContext<TeamSceneHomeHeight | null>(null)

/**
 * A scene's drawn height and resize bounds: its own outside the Home; on the Home, the Home's
 * opening height and floor, kept under the Home's key, still capped by the stage's own maximum.
 */
export function useTeamSceneHeight(
  ownKey: string,
  own: { min: number; max: number }
): {
  height: number
  bounds: { min: number; max: number }
  setWanted: (next: number | null) => void
} {
  const home = useContext(TeamSceneHomeHeightContext)
  const [wanted, setWanted] = useTeamBuildingHeight(home?.key ?? ownKey)
  if (!home) {
    return { height: teamBuildingHeightOf(wanted, own), bounds: own, setWanted }
  }
  const bounds = { min: Math.min(home.min, own.max), max: Math.max(own.max, home.initial) }
  return { height: teamBuildingHeightOf(wanted ?? home.initial, bounds), bounds, setWanted }
}

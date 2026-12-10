import { createContext, useContext } from 'react'

/**
 * The height a 3D scene draws at as a compact strip (the lead's Home), or null for its own height.
 * A strip shows the whole stage small, with no resize handle and no camera buttons (ORCA-1652).
 */
export const TeamSceneCompactContext = createContext<number | null>(null)

export const useTeamSceneCompactHeight = (): number | null => useContext(TeamSceneCompactContext)

import type { TeamSceneStewardMove } from '../../../../shared/team-scene/team-scene-types'

/** Where a 3D scene's steward is, for specs: at its post, on a visit, or off the stage. */
export type Scene3dStewardWhere = 'post' | 'visit' | ''

/** What the steward says while it stands by a member: its head (`top`) and feet in canvas px. */
export type Scene3dStewardSays = {
  move: TeamSceneStewardMove
  x: number
  top: number
  feet: number
}

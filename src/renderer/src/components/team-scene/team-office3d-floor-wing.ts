import * as THREE from 'three'
import type { Office3dFloor } from '../../../../shared/team-scene/team-office3d-layout'
import type { TeamSceneMemberInput } from '../../../../shared/team-scene/team-scene-types'
import { TEAM_STEWARD_NAME } from '../../../../shared/team-panel-steward'
import type { DioramaKit } from './team-diorama-kit'
import { office3dDev } from './team-office3d-dev'
import type { Office3dPalette } from './team-office3d-floor'
import { paintOffice3dWall } from './team-office3d-screens'
import { OFFICE3D_SIT_Y, poseOffice3dSeated } from './team-office3d-seated-poses'
import { office3dStewardOffice } from './team-office3d-steward-office'
import { office3dControlRoom, office3dLeadOffice } from './team-office3d-wing'
import type { TeamSceneStatusColors } from './team-scene-painter-marks'

// Why the stage's repaint pace: a canvas upload each frame costs more than it shows.
const REPAINT = 0.4

/**
 * A floor's wing: the lead's office, Jev's control room with Jev at its console, and the
 * steward's office (ORCA-1692). Returns the box the floor's chip keeps clear of, or null.
 */
export function office3dFloorWing(args: {
  kit: DioramaKit
  X: Office3dPalette
  floor: Office3dFloor
  dark: boolean
  world: THREE.Object3D
  /** The figures a Team row can light; Jev joins them as 'advisor'. */
  figures: Map<string, THREE.Object3D>
  ticks: ((t: number) => void)[]
  members: ReadonlyMap<string, TeamSceneMemberInput>
  status: TeamSceneStatusColors
}): THREE.Box3 | null {
  const { kit, X, floor, dark, world, figures, ticks } = args
  const wing = new THREE.Box3()
  if (floor.office) {
    const office = office3dLeadOffice(kit, X, floor)
    world.add(office)
    wing.expandByObject(office)
  }
  const room = office3dControlRoom(kit, X, floor, dark)
  if (room && floor.controlRoom) {
    world.add(room.group)
    wing.expandByObject(room.group)
    const advisor = office3dDev(`advisor:${floor.key}`, 'advisor')
    const [cx, cz] = floor.controlRoom.chair
    advisor.g.position.set(cx, 0, cz)
    advisor.baseY = floor.controlRoom.y + OFFICE3D_SIT_Y
    advisor.g.rotation.y = Math.PI - 0.35
    advisor.g.userData.seated = 'advisor'
    figures.set('advisor', figures.get('advisor') ?? advisor.g)
    world.add(advisor.g)
    ticks.push((t) => poseOffice3dSeated(advisor, 'type', t))
    const floorMembers = floor.seats.flatMap((s) => (s.key && args.members.get(s.key)) || [])
    let shown = -Infinity
    ticks.push((t) => {
      if (t - shown < REPAINT && t >= shown) {
        return
      }
      shown = t
      room.wall?.redraw((g, w, h) =>
        paintOffice3dWall(g, w, h, floorMembers, floor.reachable, args.status, t)
      )
    })
  }
  const steward = office3dStewardOffice(kit, X, floor, dark, TEAM_STEWARD_NAME)
  if (steward) {
    world.add(steward.group)
    wing.expandByObject(steward.group)
    ticks.push(steward.tick)
  }
  return wing.isEmpty() ? null : wing
}

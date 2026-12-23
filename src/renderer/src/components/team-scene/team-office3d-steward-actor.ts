import * as THREE from 'three'
import {
  OFFICE3D_PITCH,
  type Office3dLayout
} from '../../../../shared/team-scene/team-office3d-layout'
import type { Office3dTraffic } from '../../../../shared/team-scene/team-office3d-traffic'
import { office3dWalkerAt } from '../../../../shared/team-scene/team-office3d-walkers'
import type { TeamSceneStewardMove } from '../../../../shared/team-scene/team-scene-types'
import type { DioramaFigure } from './team-diorama-figures'
import { poseDioramaFigure } from './team-diorama-poses'
import { office3dDev } from './team-office3d-dev'
import { OFFICE3D_SIT_Y, poseOffice3dSeated } from './team-office3d-seated-poses'
import type { Scene3dStewardSays, Scene3dStewardWhere } from './team-scene3d-steward-says'

/**
 * The steward in the 3D Office (owner, ORCA-1692): at its desk in its office it sits and types; for
 * a move it gets up, takes the stair and the lift on the building's clock, stands by the member
 * with its raise or lower and its line, and comes back to sit, at one size all the way.
 */
export function office3dStewardActor(
  world: THREE.Object3D,
  layout: Office3dLayout,
  traffic: Office3dTraffic | undefined
): {
  figure: DioramaFigure
  tick: (t: number) => void
  says: (camera: THREE.Camera, size: { width: number; height: number }) => Scene3dStewardSays | null
  focus: () => THREE.Vector3 | null
  where: () => Scene3dStewardWhere
} {
  const room = layout.floors.find((f) => f.lead && f.stewardOffice)?.stewardOffice ?? null
  const figure = office3dDev('steward', 'steward')
  figure.g.name = 'office3d-steward'
  world.add(figure.g)
  figure.g.visible = room !== null
  let told: TeamSceneStewardMove | null = null
  let visiting = false
  const head = new THREE.Vector3()
  const sit = (t: number) => {
    figure.g.position.set(room!.chair[0], 0, room!.chair[1])
    figure.baseY = room!.y + OFFICE3D_SIT_Y
    figure.g.rotation.y = 0
    figure.g.userData.seated = 'steward'
    poseOffice3dSeated(figure, 'type', t)
  }
  const tick = (t: number) => {
    told = null
    visiting = false
    figure.g.userData.seated = undefined
    if (!room) {
      return
    }
    const round = traffic?.steward
    const step = round?.steps.find((s) => t >= s.start && t < s.start + s.dur)
    if (!round || !step || (step.kind === 'hold' && step.pose === 'desk')) {
      sit(t)
      return
    }
    visiting = true
    const at = office3dWalkerAt(round, t)
    figure.g.position.set(at.at[0], 0, at.at[1])
    figure.baseY = at.floor * OFFICE3D_PITCH
    if (at.heading && Math.hypot(at.heading[0], at.heading[1]) > 1e-6) {
      figure.g.rotation.y = Math.atan2(at.heading[0], at.heading[1])
    }
    const note = step.kind === 'hold' ? step.note : undefined
    if (note?.move) {
      told = note.move
      poseDioramaFigure(figure, 'talk', t)
      const arm: [number, number, number] =
        told.lift === 'raise'
          ? [0, 0, 2.45 + Math.sin(t * 2.4) * 0.1]
          : [-0.5, 0, 0.45 - Math.abs(Math.sin(t * 3)) * 0.2]
      // Why the right arm: the Office steward holds its clipboard in the left.
      figure.arms[1]!.rotation.set(...arm)
      return
    }
    poseDioramaFigure(figure, at.pose === 'walk' ? 'walk' : 'idle', t)
    if (at.pose === 'call') {
      figure.arms[1]!.rotation.x = -1.3
    }
  }
  const says = (camera: THREE.Camera, size: { width: number; height: number }) => {
    if (!told) {
      return null
    }
    figure.g.updateMatrixWorld(true)
    const p = figure.head
      .getWorldPosition(head)
      .setY(head.y + 0.45 * figure.g.scale.y)
      .project(camera)
    const yOf = (ndc: number) => Math.round(((1 - ndc) / 2) * size.height)
    const f = figure.g.getWorldPosition(new THREE.Vector3()).project(camera)
    return Math.abs(f.x) > 1 || Math.abs(f.y) > 1
      ? null
      : { move: told, x: Math.round(((p.x + 1) / 2) * size.width), top: yOf(p.y), feet: yOf(f.y) }
  }
  return {
    figure,
    tick,
    says,
    focus: () => (visiting ? figure.g.position : null),
    where: () => (visiting ? 'visit' : figure.g.visible ? 'post' : '')
  }
}

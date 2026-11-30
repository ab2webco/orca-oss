import * as THREE from 'three'
import {
  scene3dStewardAt,
  type Scene3dStewardVisits
} from '../../../../shared/team-scene/team-scene3d-steward'
import type { TeamSceneStewardMove } from '../../../../shared/team-scene/team-scene-types'
import type { DioramaFigure } from './team-diorama-figures'
import { poseDioramaFigure } from './team-diorama-poses'
import { scene3dProbeSays, scene3dProbeTick } from './scene3d-steward-probe'

type Point = readonly [number, number]

/** Where the steward walks for one member: from `path[0]` to its shoulder (last), facing it. */
export type Scene3dStewardPlace = { path: readonly Point[]; face: Point; y: number; scale: number }

/** What the steward says while it stands by a member: its head (`top`) and feet in canvas px. */
export type Scene3dStewardSays = {
  move: TeamSceneStewardMove
  x: number
  top: number
  feet: number
}

/** The point `d` along the path, and the way the path runs there. */
function along(path: readonly Point[], d: number): { at: Point; heading: Point } {
  let left = d
  for (let i = 1; i < path.length; i++) {
    const [a, b] = [path[i - 1]!, path[i]!]
    const len = Math.hypot(b[0] - a[0], b[1] - a[1])
    if (left <= len || i === path.length - 1) {
      const k = len > 0 ? Math.min(1, left / len) : 1
      const at: Point = [a[0] + (b[0] - a[0]) * k, a[1] + (b[1] - a[1]) * k]
      return { at, heading: [b[0] - a[0], b[1] - a[1]] }
    }
    left -= len
  }
  return { at: path[0]!, heading: [0, 1] }
}

/**
 * The Orca steward on a 3D stage (ORCA-1386): it walks the member's path to its shoulder, raises or
 * lowers its free arm while it says why, and walks back out.
 */
export function scene3dStewardActor(
  figure: DioramaFigure,
  visits: Scene3dStewardVisits,
  placeOf: (key: string) => Scene3dStewardPlace | null
): {
  tick: (t: number) => void
  says: (camera: THREE.Camera, size: { width: number; height: number }) => Scene3dStewardSays | null
} {
  const baseScale = figure.g.scale.x
  figure.g.visible = false
  let told: TeamSceneStewardMove | null = null
  const head = new THREE.Vector3()
  const tick = (t: number) => {
    const now = scene3dStewardAt(visits, t)
    const place = now ? placeOf(now.visit.key) : null
    told = null
    figure.g.visible = place !== null
    if (!now || !place) {
      scene3dProbeTick(!now ? 'noVisit' : 'noPlace')
      return
    }
    scene3dProbeTick(now.stage === 'tell' ? 'told' : 'walking')
    const p = place.path
    const total = p
      .slice(1)
      .reduce((sum, b, i) => sum + Math.hypot(b[0] - p[i]![0], b[1] - p[i]![1]), 0)
    const { at, heading } = along(p, now.reach * total)
    figure.g.position.set(at[0], 0, at[1])
    figure.baseY = place.y
    // Why it grows in and shrinks out: it appears and leaves where nobody stands, as with a puff.
    figure.g.scale.setScalar(baseScale * place.scale * Math.min(1, 0.2 + now.reach * 3))
    const tell = now.stage === 'tell'
    const back = now.stage === 'out' ? -1 : 1
    const [hx, hz] = tell ? [place.face[0] - at[0], place.face[1] - at[1]] : heading
    figure.g.rotation.y = Math.atan2(tell ? hx : hx * back, tell ? hz : hz * back)
    poseDioramaFigure(figure, tell ? 'talk' : 'walk', t)
    if (tell) {
      told = now.visit.move
      // Why the right arm: the Office steward holds its clipboard in the left.
      figure.arms[1]!.rotation.set(
        ...((told.lift === 'raise'
          ? [0, 0, 2.45 + Math.sin(t * 2.4) * 0.1]
          : [-0.5, 0, 0.45 - Math.abs(Math.sin(t * 3)) * 0.2]) as [number, number, number])
      )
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
    const feet = yOf(figure.g.getWorldPosition(new THREE.Vector3()).project(camera).y)
    scene3dProbeSays(Math.abs(p.x) > 1 || Math.abs(p.y) > 1 ? p : null)
    return Math.abs(p.x) > 1 || Math.abs(p.y) > 1
      ? null
      : { move: told, x: Math.round(((p.x + 1) / 2) * size.width), top: yOf(p.y), feet }
  }
  return { tick, says }
}

import * as THREE from 'three'
import {
  scene3dStewardAt,
  type Scene3dStewardVisits
} from '../../../../shared/team-scene/team-scene3d-steward'
import type { TeamSceneStewardMove } from '../../../../shared/team-scene/team-scene-types'
import type { DioramaFigure } from './team-diorama-figures'
import { poseDioramaFigure } from './team-diorama-poses'

type Point = readonly [number, number]

/**
 * Where the steward walks for one member: from `path[0]` to its shoulder (last), facing it.
 * `fromPost`: the path starts at its post; otherwise it comes out of the lift or from behind.
 */
export type Scene3dStewardPlace = {
  path: readonly Point[]
  face: Point
  y: number
  scale: number
  fromPost?: true
}

/** Where it rests between visits, facing `face`, while the team has a steward (ORCA-1692).
 * `rest` poses it there (the Office seats it at its desk); without, it stands idle. */
export type Scene3dStewardPost = {
  at: Point
  face: Point
  y: number
  scale: number
  rest?: (figure: DioramaFigure, t: number) => void
}

export type Scene3dStewardWhere = 'post' | 'visit' | ''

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

/** The Orca steward on a 3D stage (ORCA-1386): its post, and its walk, gesture and line for each visit. */
export function scene3dStewardActor(
  figure: DioramaFigure,
  visits: Scene3dStewardVisits,
  placeOf: (key: string) => Scene3dStewardPlace | null,
  post: Scene3dStewardPost | null
): {
  tick: (t: number) => void
  says: (camera: THREE.Camera, size: { width: number; height: number }) => Scene3dStewardSays | null
  focus: () => THREE.Vector3 | null
  /** Where it is, for specs: at its post, on a visit, or off the stage. */
  where: () => Scene3dStewardWhere
} {
  const baseScale = figure.g.scale.x
  figure.g.visible = false
  let told: TeamSceneStewardMove | null = null
  // Why apart from visible: a camera follows its visit, never the steward standing at its post.
  let visiting = false
  const head = new THREE.Vector3()
  const tick = (t: number) => {
    const now = scene3dStewardAt(visits, t)
    const place = now ? placeOf(now.visit.key) : null
    told = null
    // Why cleared each frame: only a rest that seats it marks it seated, for the chips to keep clear.
    figure.g.userData.seated = undefined
    const atPost = post && visits.last?.steward && !place?.fromPost ? post : null
    figure.g.visible = place !== null || atPost !== null
    visiting = place !== null
    if (!now || !place) {
      if (atPost) {
        figure.g.position.set(atPost.at[0], 0, atPost.at[1])
        figure.baseY = atPost.y
        figure.g.scale.setScalar(baseScale * atPost.scale)
        const [fx, fz] = [atPost.face[0] - atPost.at[0], atPost.face[1] - atPost.at[1]]
        figure.g.rotation.y = Math.atan2(fx, fz)
        if (atPost.rest) {
          atPost.rest(figure, t)
        } else {
          poseDioramaFigure(figure, 'idle', t)
        }
      }
      return
    }
    const p = place.path
    const total = p
      .slice(1)
      .reduce((sum, b, i) => sum + Math.hypot(b[0] - p[i]![0], b[1] - p[i]![1]), 0)
    const { at, heading } = along(p, now.reach * total)
    figure.g.position.set(at[0], 0, at[1])
    figure.baseY = place.y
    // Why it grows in and shrinks out off its post: it comes out of the lift or from behind.
    const grow = place.fromPost ? 1 : Math.min(1, 0.2 + now.reach * 3)
    figure.g.scale.setScalar(baseScale * place.scale * grow)
    const tell = now.stage === 'tell'
    const back = now.stage === 'out' ? -1 : 1
    const [hx, hz] = tell ? [place.face[0] - at[0], place.face[1] - at[1]] : heading
    figure.g.rotation.y = Math.atan2(tell ? hx : hx * back, tell ? hz : hz * back)
    poseDioramaFigure(figure, tell ? 'talk' : 'walk', t)
    if (tell) {
      told = now.visit.move
      const arm: [number, number, number] =
        told.lift === 'raise'
          ? [0, 0, 2.45 + Math.sin(t * 2.4) * 0.1]
          : [-0.5, 0, 0.45 - Math.abs(Math.sin(t * 3)) * 0.2]
      // Why the right arm: the Office steward holds its clipboard in the left.
      figure.arms[1]!.rotation.set(...arm)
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
    tick,
    says,
    focus: () => (visiting ? figure.g.position : null),
    where: () => (visiting ? 'visit' : figure.g.visible ? 'post' : '')
  }
}

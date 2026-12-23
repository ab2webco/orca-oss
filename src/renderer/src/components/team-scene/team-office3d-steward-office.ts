import * as THREE from 'three'
import {
  OFFICE3D_STEWARD_DESK,
  type Office3dFloor
} from '../../../../shared/team-scene/team-office3d-layout'
import type { DioramaKit } from './team-diorama-kit'
import { office3dChair, type Office3dPalette } from './team-office3d-floor'
import { office3dCanvas, paintOffice3dStewardScreen } from './team-office3d-screens'
import { office3dBalconyStair, office3dGlass, office3dGlassSide } from './team-office3d-wing'

// Why its screen at the stage's repaint pace: a canvas upload each frame costs more than it shows.
const REPAINT = 0.4

/**
 * The steward's own office (owner, ORCA-1692): the balcony's right end, behind a glass partition,
 * with its desk, tablet and chair. The same room whether Jev's control room is beside
 * it or not, so the steward never seems to move house; the stair from the lead's office arrives here.
 */
export function office3dStewardOffice(
  k: DioramaKit,
  X: Office3dPalette,
  floor: Office3dFloor,
  night: boolean
): { group: THREE.Group; tick: (t: number) => void } | null {
  const room = floor.stewardOffice
  if (!room) {
    return null
  }
  const { mesh, box, mat } = k
  const g = new THREE.Group()
  g.position.set(room.x, room.y, 0)
  const [W, depth, h] = [room.width, room.depth, 3.5]
  mesh(box(W, 0.14, depth), mat(X.floor), W / 2, -0.07, depth / 2, g, false)
  mesh(box(W, 0.3, depth), mat(X.slab), W / 2, -0.29, depth / 2, g, false)
  mesh(box(W + 0.15, h, 0.3), mat(X.wall), W / 2 + 0.07, h / 2, -0.15, g)
  // The partition: glass on its left, toward Jev's room or the open balcony, and the rail in front.
  // Why no front post: from the default camera it stood across Jev's head beside it.
  office3dGlassSide(k, X, g, h, depth, false, false)
  mesh(box(W, 0.9, 0.04), office3dGlass(), W / 2, 0.45, depth, g, false)
  office3dBalconyStair(k, X, g, room.stair[0] - room.x, room.y - floor.y)
  // The stairwell: a dark opening with a metal rim where the steps arrive, so they read as coming
  // up through the floor and not ending under it (lead review, ORCA-1692).
  const [sx, sz] = [room.stair[0] - room.x, room.stair[1]]
  const well = mesh(box(0.9, 0.02, 0.9), mat(0x14171c), sx, 0.012, sz, g, false)
  well.name = 'office3d-stairwell'
  for (const [w, d, ox, oz] of [
    [1, 0.05, 0, -0.475],
    [1, 0.05, 0, 0.475],
    [0.05, 1, -0.475, 0],
    [0.05, 1, 0.475, 0]
  ] as const) {
    mesh(box(w, 0.04, d), mat(X.metal), sx + ox, 0.02, sz + oz, g, false)
  }
  // The desk faces the room, as the lead's does below; a tablet lies on it, low enough that the
  // steward's face and chest show over it (lead review, ORCA-1692).
  const [dx, dz] = [room.desk[0] - room.x, room.desk[1]]
  const { width: dw, depth: dd } = OFFICE3D_STEWARD_DESK
  mesh(box(dw, 0.08, dd), mat(0x7a4f32), dx, 0.98, dz, g)
  mesh(box(dw - 0.1, 0.86, 0.06), mat(0x6a4329), dx, 0.5, dz + dd / 2 - 0.03, g)
  const screen = office3dCanvas(200, 130)
  const tablet = new THREE.Group()
  tablet.position.set(dx, 1.05, dz - 0.05)
  tablet.rotation.x = 1.2
  g.add(tablet)
  mesh(box(0.46, 0.3, 0.025), mat(X.monitor), 0, 0, 0, tablet)
  if (screen) {
    const face = mesh(
      new THREE.PlaneGeometry(0.42, 0.26),
      k.basic(0xffffff, { map: screen.tex }),
      0,
      0,
      -0.014,
      tablet,
      false
    )
    face.rotation.y = Math.PI
  }
  office3dChair(k, X, g, room.chair[0] - room.x, room.chair[1], Math.PI)
  if (night) {
    k.glow(g, dx, 1.2, dz - 0.2, 0x5ee0e0, 1.2, 0.2)
  }
  let painted = -Infinity
  const tick = (t: number) => {
    if (t - painted < REPAINT && t >= painted) {
      return
    }
    painted = t
    screen?.redraw((c, w, sh) => paintOffice3dStewardScreen(c, w, sh, t))
  }
  return { group: g, tick }
}

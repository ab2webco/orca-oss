import * as THREE from 'three'
import type { Office3dFloor } from '../../../../shared/team-scene/team-office3d-layout'
import type { DioramaKit } from './team-diorama-kit'
import { office3dChair, type Office3dPalette } from './team-office3d-floor'
import { office3dCanvas, paintOffice3dStewardScreen } from './team-office3d-screens'
import { office3dBalconyStair, office3dGlass, office3dGlassSide } from './team-office3d-wing'

// Why its screen at the stage's repaint pace: a canvas upload each frame costs more than it shows.
const REPAINT = 0.4
const PLATE_FONT = '600 30px Geist, ui-sans-serif, system-ui, sans-serif'

/**
 * The steward's own office (owner, ORCA-1692): the balcony's right end, behind a glass partition,
 * with its desk, screen, chair and name plate. The same room whether Jev's control room is beside
 * it or not, so the steward never seems to move house; the stair from the lead's office arrives here.
 */
export function office3dStewardOffice(
  k: DioramaKit,
  X: Office3dPalette,
  floor: Office3dFloor,
  night: boolean,
  name: string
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
  office3dGlassSide(k, X, g, h, depth, false)
  mesh(box(W, 0.9, 0.04), office3dGlass(), W / 2, 0.45, depth, g, false)
  office3dBalconyStair(k, X, g, W - 0.6, room.y - floor.y)
  // The desk faces the room, as the lead's does below, its screen toward the steward.
  const [dx, dz] = [room.desk[0] - room.x, room.desk[1]]
  mesh(box(1.2, 0.08, 0.55), mat(0x7a4f32), dx, 0.98, dz, g)
  mesh(box(1.1, 0.86, 0.06), mat(0x6a4329), dx, 0.5, dz + 0.24, g)
  const screen = office3dCanvas(200, 130)
  mesh(box(0.62, 0.42, 0.05), mat(X.monitor), dx, 1.32, dz - 0.14, g)
  if (screen) {
    const face = mesh(
      new THREE.PlaneGeometry(0.56, 0.36),
      k.basic(0xffffff, { map: screen.tex }),
      dx,
      1.32,
      dz - 0.17,
      g,
      false
    )
    face.rotation.y = Math.PI
  }
  // Its name on the desk's front, where the camera reads it.
  const plate = office3dCanvas(320, 56)
  if (plate) {
    plate.redraw((c, w, ph) => {
      c.fillStyle = 'rgba(12,14,18,0.78)'
      c.beginPath()
      c.roundRect(0, 0, w, ph, 10)
      c.fill()
      c.font = PLATE_FONT
      c.fillStyle = '#f7f8f9'
      c.textAlign = 'center'
      c.textBaseline = 'middle'
      c.fillText(name, w / 2, ph / 2 + 1, w - 20)
    })
    mesh(
      new THREE.PlaneGeometry(0.86, 0.15),
      k.basic(0xffffff, { map: plate.tex, transparent: true }),
      dx,
      0.66,
      dz + 0.275,
      g,
      false
    )
  }
  office3dChair(k, X, g, room.chair[0] - room.x, room.chair[1], Math.PI)
  if (night) {
    k.glow(g, dx, 1.32, dz - 0.3, 0x5ee0e0, 1.6, 0.25)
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

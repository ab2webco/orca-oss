import * as THREE from 'three'
import {
  OFFICE3D_SEAT_Z,
  type Office3dLayout
} from '../../../../shared/team-scene/team-office3d-layout'
import type { DioramaFit } from './team-diorama-camera'
import { dioramaFollow, dioramaSpanOf, dioramaUnitsOf } from './team-diorama-view'

/** Where each floor's people sit: its desk row and Jev's chair, with their scale. */
function seatsByFloor(layout: Office3dLayout) {
  return layout.floors.map((floor) => {
    const room = floor.controlRoom
    return {
      y: floor.y,
      feet: [
        ...floor.seats.map((seat) => ({
          at: new THREE.Vector3(seat.x, floor.y, OFFICE3D_SEAT_Z),
          scale: floor.scale
        })),
        ...(room ? [{ at: new THREE.Vector3(room.chair[0], room.y, room.chair[1]), scale: 1 }] : [])
      ]
    }
  })
}

/**
 * The 3D Office's camera aims, for the stage fitted as `fit`. `follow` looks at `lead` and keeps
 * its floor's desk row and Jev's balcony in view below the `covered` px the camera buttons take
 * (ORCA-1561); `keepInside` holds an aim where the frame stays on the building.
 */
export function office3dCameraAims(
  fit: DioramaFit,
  layout: Office3dLayout,
  lead: THREE.Object3D,
  size: { width: number; covered: number }
) {
  // Why clamped: centred on a lead at the bottom floor, half the frame showed nothing under it.
  const right = new THREE.Vector3().setFromMatrixColumn(fit.camera.matrixWorld, 0)
  const up = new THREE.Vector3().setFromMatrixColumn(fit.camera.matrixWorld, 1)
  const { min, max } = fit.ground
  const corners = [min.x, max.x].flatMap((x) =>
    [min.y, max.y].flatMap((y) => [min.z, max.z].map((z) => new THREE.Vector3(x, y, z)))
  )
  const span = (axis: THREE.Vector3) => {
    const d = corners.map((c) => c.dot(axis))
    return [Math.min(...d), Math.max(...d)] as const
  }
  const [rights, ups] = [span(right), span(up)]
  const clampAxis = (v: number, [lo, hi]: readonly [number, number], half: number) =>
    hi - lo <= 2 * half ? (lo + hi) / 2 : Math.min(hi - half, Math.max(lo + half, v))
  // Why `band` over the top: the camera buttons cover it, so the frame may reach past the roof by it.
  const keepInside = (p: THREE.Vector3, zoom: number, band = 0): THREE.Vector3 => {
    const r = p.dot(right)
    const u = p.dot(up)
    const r2 = clampAxis(r, rights, fit.camera.right / zoom)
    const u2 = clampAxis(u, [ups[0], ups[1] + band], fit.camera.top / zoom)
    return p
      .clone()
      .addScaledVector(right, r2 - r)
      .addScaledVector(up, u2 - u)
  }
  const tall = new THREE.Box3().setFromObject(lead).getSize(new THREE.Vector3()).y
  const bodyOf = (at: THREE.Vector3, scale: number) => [at, at.clone().setY(at.y + tall * scale)]
  const floors = seatsByFloor(layout).map((s) => ({
    y: s.y,
    keep: s.feet.flatMap((f) => bodyOf(f.at, f.scale))
  }))
  /** World units the buttons' band takes at `zoom`. */
  const band = (zoom: number) => dioramaUnitsOf(fit, size.covered, size.width, zoom)
  const follow = () => {
    const at = lead.position
    const floor = floors.findLast((s) => s.y <= at.y + 0.5) ?? floors[0]
    const keep = dioramaSpanOf([...bodyOf(at, 1), ...(floor?.keep ?? [])])
    const { aim, zoom } = dioramaFollow(fit, at, keep, size.width, size.covered)
    return { aim: keepInside(aim, zoom, band(zoom)), zoom }
  }
  return { up, keepInside, follow, band }
}

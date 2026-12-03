import * as THREE from 'three'
import { DIORAMA_VIEW, type DioramaFit } from './team-diorama-camera'

// Why a view that outlives the stage: each read rebuilds the stage, and the camera must stay where
// the viewer left it, or keep following the lead, without a jump (owner, ORCA-1296).

/** Following the lead (the default), framing the whole world, or where the viewer moved it. */
export type DioramaCameraMode = 'lead' | 'all' | 'free'

export type DioramaView = {
  mode: DioramaCameraMode
  target: THREE.Vector3 | null
  zoom: number
  goal: THREE.Vector3
  goalZoom: number
  unitsPerPx: number
  lastT: number | null
}

export const dioramaView = (): DioramaView => ({
  mode: 'lead',
  target: null,
  zoom: 1,
  goal: new THREE.Vector3(),
  goalZoom: 1,
  unitsPerPx: 0.05,
  lastT: null
})

/** How far the viewer can zoom out and in. */
export const DIORAMA_ZOOM = { min: 0.8, max: 5 }
const clampZoom = (z: number) => Math.max(DIORAMA_ZOOM.min, Math.min(DIORAMA_ZOOM.max, z))

// The screen's right and up in the world, fixed by the isometric view.
const basis = (() => {
  const cam = new THREE.OrthographicCamera()
  cam.position.copy(DIORAMA_VIEW)
  cam.lookAt(0, 0, 0)
  cam.updateMatrixWorld()
  return {
    right: new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 0),
    up: new THREE.Vector3().setFromMatrixColumn(cam.matrixWorld, 1)
  }
})()

function enterFree(view: DioramaView): void {
  if (view.mode === 'free') {
    return
  }
  view.mode = 'free'
  if (view.target) {
    view.goal.copy(view.target)
  }
  view.goalZoom = view.zoom
}

/** Drags the world under the pointer by `dx`, `dy` screen pixels; the viewer takes the camera. */
export function dioramaPan(view: DioramaView, dx: number, dy: number): void {
  enterFree(view)
  view.goal
    .addScaledVector(basis.right, -dx * view.unitsPerPx)
    .addScaledVector(basis.up, dy * view.unitsPerPx)
  view.target?.copy(view.goal)
}

/** Zooms by `factor` (above 1 is closer); the viewer takes the camera. */
export function dioramaZoomBy(view: DioramaView, factor: number): void {
  enterFree(view)
  view.goalZoom = clampZoom(view.goalZoom * factor)
}

/** The zoom that follows the lead: close enough to read a member, whatever the world's width. */
export const dioramaLeadZoom = (span: number): number => Math.max(1.2, Math.min(3, span / 16))

/** Where a set of world points lies along the screen's right and up, in world units. */
export type DioramaSpan = { r: readonly [number, number]; u: readonly [number, number] }

export function dioramaSpanOf(points: readonly THREE.Vector3[]): DioramaSpan {
  const rs = points.map((p) => p.dot(basis.right))
  const us = points.map((p) => p.dot(basis.up))
  return { r: [Math.min(...rs), Math.max(...rs)], u: [Math.min(...us), Math.max(...us)] }
}

/** The room a followed span keeps from the frame's edges, in world units on each axis. */
const FOLLOW_ROOM = 1

/** World units that `px` canvas px take at `zoom`. */
export const dioramaUnitsOf = (fit: DioramaFit, px: number, widthPx: number, zoom: number) =>
  (px * (fit.camera.right - fit.camera.left)) / zoom / Math.max(1, widthPx)

/**
 * Where following the lead looks, and how close: at `lead`, moved and zoomed out only as far as it
 * takes for all of `keep` to show below a `covered` px band at the frame's top. The camera buttons
 * sit there, and Jev's balcony or tower and the Office's desk row were drawn under them, out of a
 * pointer's reach (ORCA-1561). Never closer than the lead zoom.
 */
export function dioramaFollow(
  fit: DioramaFit,
  lead: THREE.Vector3,
  keep: DioramaSpan,
  widthPx: number,
  covered: number
): { aim: THREE.Vector3; zoom: number } {
  const { camera } = fit
  const span = dioramaSpanOf([lead])
  const r = [Math.min(keep.r[0], span.r[0]), Math.max(keep.r[1], span.r[1])] as const
  const u = [Math.min(keep.u[0], span.u[0]), Math.max(keep.u[1], span.u[1])] as const
  const w = camera.right - camera.left
  const h = camera.top - camera.bottom - (covered * w) / Math.max(1, widthPx)
  const fits = Math.min(w / (r[1] - r[0] + FOLLOW_ROOM), h / (u[1] - u[0] + FOLLOW_ROOM))
  const zoom = clampZoom(Math.min(dioramaLeadZoom(fit.span), fits))
  // The centre of the frame below the band, kept where every edge of `keep` stays inside it.
  const along = (at: number, [lo, hi]: readonly [number, number], size: number) => {
    const half = size / 2 / zoom - FOLLOW_ROOM / 2
    return Math.max(hi - half, Math.min(lo + half, at))
  }
  const band = dioramaUnitsOf(fit, covered, widthPx, zoom)
  // Why from the lead: the same picture from any depth, but the aim stays by the lead in the world.
  const aim = lead
    .clone()
    .addScaledVector(basis.right, along(span.r[0], r, w) - span.r[0])
    .addScaledVector(basis.up, along(span.u[0], u, h) + band / 2 - span.u[0])
  return { aim, zoom }
}

/**
 * Aims the camera for the frame at `t`: at the lead, at the whole world, or where the viewer left
 * it, easing there so a change of mode never jumps. The first frame of a view snaps. `leadZoom` is
 * how close following the lead looks, by default `dioramaLeadZoom`.
 */
export function dioramaAim(
  view: DioramaView,
  fit: DioramaFit,
  lead: THREE.Vector3,
  widthPx: number,
  t: number,
  leadZoom = dioramaLeadZoom(fit.span)
): void {
  const goal = view.mode === 'lead' ? lead : view.mode === 'all' ? fit.center : view.goal
  const goalZoom = view.mode === 'lead' ? leadZoom : view.mode === 'all' ? 1 : view.goalZoom
  const dt = view.lastT === null ? 0 : Math.min(0.1, Math.max(0, t - view.lastT))
  view.lastT = t
  if (!view.target) {
    view.target = goal.clone()
    view.zoom = goalZoom
  } else {
    const follow = 1 - (view.mode === 'lead' ? 0.06 : 0.002) ** dt
    view.target.lerp(goal, follow)
    view.zoom += (goalZoom - view.zoom) * follow
  }
  const camera = fit.camera
  camera.zoom = view.zoom
  camera.position.copy(view.target).addScaledVector(DIORAMA_VIEW, 80)
  camera.lookAt(view.target)
  camera.updateProjectionMatrix()
  view.unitsPerPx = (camera.right - camera.left) / camera.zoom / Math.max(1, widthPx)
}

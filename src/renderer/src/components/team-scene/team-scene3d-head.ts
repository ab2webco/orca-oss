import * as THREE from 'three'
import type { DioramaFigure } from './team-diorama-figures'

const head = new THREE.Vector3()
const feet = new THREE.Vector3()

/**
 * Where a figure's line hangs on the canvas: over its head (`top`), its `feet`, and its `x`, in
 * canvas px; null while the figure stands out of frame.
 */
export function scene3dHeadOf(
  figure: DioramaFigure,
  camera: THREE.Camera,
  size: { width: number; height: number }
): { x: number; top: number; feet: number } | null {
  figure.g.updateMatrixWorld(true)
  const p = figure.head
    .getWorldPosition(head)
    .setY(head.y + 0.45 * figure.g.scale.y)
    .project(camera)
  const f = figure.g.getWorldPosition(feet).project(camera)
  if (Math.abs(f.x) > 1 || Math.abs(f.y) > 1) {
    return null
  }
  const yOf = (ndc: number) => Math.round(((1 - ndc) / 2) * size.height)
  return { x: Math.round(((p.x + 1) / 2) * size.width), top: yOf(p.y), feet: yOf(f.y) }
}

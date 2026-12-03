import * as THREE from 'three'
import { DIORAMA_INK } from './team-diorama-unit-parts'

// Why its own file: the phone's WebView draws the stage but has no hover store, so this stays
// free of zustand and React (ORCA-1336).

type Point = { x: number; y: number }
type Size = { width: number; height: number }

/** The key of the figure drawn under `at` (canvas pixels), the nearest when two overlap. */
export function scene3dPick(
  camera: THREE.Camera,
  figures: ReadonlyMap<string, THREE.Object3D>,
  at: Point,
  size: Size
): string | null {
  const ray = new THREE.Raycaster()
  ray.setFromCamera(
    new THREE.Vector2((at.x / size.width) * 2 - 1, 1 - (at.y / size.height) * 2),
    camera
  )
  let best: { key: string; distance: number } | null = null
  for (const [key, figure] of figures) {
    if (!figure.visible) {
      continue
    }
    const hit = ray.intersectObject(figure, true)[0]
    if (hit && (!best || hit.distance < best.distance)) {
      best = { key, distance: hit.distance }
    }
  }
  return best?.key ?? null
}

// Why per unit of the figure's scale: a scale-1 figure is about 0.94 wide at the head, and both
// stages draw figures at 1.6 or more, so a fixed 0.6 hid under a seated body (ORCA-1551).
const RING_RADIUS = 0.68
const RING_INNER = 0.6
// Why an ink edge: the light theme's working blue is close to the lit grass's brightness.
const RING_INK = 0.08
const RING_GAP = 0.05
// Why 0.06: a Figures member stands on its plot's 0.05 pad; the ring lies above it, not in it.
const RING_LIFT = 0.06
// Why: a figure a body's height above or below stands on another level, so its ring can never
// reach it; Office Jev's balcony chair is 0.5 across from the lead's desk, 4.6 above (ORCA-1358).
const LEVEL_HEIGHT = 1.3

/** A ring on the surface the lit figure stands on, under its feet, never reaching a neighbour. */
export function scene3dHoverMark(parent: THREE.Object3D, color: string) {
  // Why depth-tested: drawn over everything, its far arc crossed the figure's waist.
  const flat = (c: THREE.ColorRepresentation) =>
    new THREE.MeshBasicMaterial({
      color: c,
      transparent: true,
      opacity: 0.95,
      depthWrite: false,
      polygonOffset: true,
      polygonOffsetFactor: -2,
      polygonOffsetUnits: -2
    })
  const ring = new THREE.Mesh(new THREE.RingGeometry(RING_INNER, 1, 48), flat(color))
  const ink = new THREE.Mesh(
    new THREE.RingGeometry(RING_INNER - RING_INK, 1 + RING_INK, 48),
    flat(DIORAMA_INK)
  )
  // Why drawn first: neither writes depth, so the band paints over the ink and leaves its edges.
  ink.renderOrder = 9
  ring.add(ink)
  ring.rotation.x = -Math.PI / 2
  ring.renderOrder = 10
  ring.visible = false
  parent.add(ring)
  const at = new THREE.Vector3()
  const other = new THREE.Vector3()
  const floor = new THREE.Vector3()
  const scale = new THREE.Vector3()
  return {
    ring,
    /** `ground`: the height, in the figure's parent, of what it rests on when that is not its origin. */
    place: (
      figure: THREE.Object3D | null,
      others: Iterable<THREE.Object3D> = [],
      ground?: number
    ) => {
      ring.visible = figure !== null
      if (!figure) {
        return
      }
      figure.getWorldPosition(at)
      // Why the origin, not the lowest point: a figure stands on its origin, and a seated Office
      // developer's legs reach forward above it, so its lowest point floated the ring at its knees.
      // Why a ground: a Figures sit lowers the origin under the island or the boat's deck (ORCA-1361).
      const base =
        ground === undefined || !figure.parent
          ? at.y
          : figure.parent.localToWorld(floor.set(figure.position.x, ground, figure.position.z)).y
      const size = figure.getWorldScale(scale).x
      let radius = RING_RADIUS * size
      for (const o of others) {
        if (o !== figure && o.visible) {
          o.getWorldPosition(other)
          if (Math.abs(other.y - at.y) > LEVEL_HEIGHT * size) {
            continue
          }
          const half = Math.hypot(other.x - at.x, other.z - at.z) / 2 - RING_GAP
          radius = Math.min(radius, half / (1 + RING_INK))
        }
      }
      ring.scale.setScalar(Math.max(radius, 0.25))
      ring.position.copy(parent.worldToLocal(at.setY(base + RING_LIFT)))
    }
  }
}

/** The layer a lit figure and its ring are drawn on again, over the scenery, after the scene. */
const OVER = 1

/** Puts `figure`'s meshes on the overlay layer, or takes them off it. */
export function scene3dMarkOver(figure: THREE.Object3D, on: boolean): void {
  figure.traverse((o) => (on ? o.layers.enable(OVER) : o.layers.disable(OVER)))
}

/**
 * Draws the overlay layer again over the frame just rendered, depth cleared first: Jev's ring on
 * its tower was hidden by the tower's roof when following framed the whole island (ORCA-1561).
 * The lit figure is drawn first, so it still hides the ring's far arc.
 */
export function scene3dDrawOver(
  renderer: THREE.WebGLRenderer,
  scene: THREE.Scene,
  camera: THREE.Camera,
  ring: THREE.Object3D
): void {
  if (!ring.visible) {
    return
  }
  ring.traverse((o) => o.layers.enable(OVER))
  scene.traverse((o) => {
    if ((o as THREE.Light).isLight) {
      o.layers.enable(OVER)
    }
  })
  const [autoClear, shadows] = [renderer.autoClear, renderer.shadowMap.autoUpdate]
  renderer.autoClear = false
  renderer.shadowMap.autoUpdate = false
  renderer.clearDepth()
  camera.layers.set(OVER)
  renderer.render(scene, camera)
  camera.layers.set(0)
  renderer.autoClear = autoClear
  renderer.shadowMap.autoUpdate = shadows
}

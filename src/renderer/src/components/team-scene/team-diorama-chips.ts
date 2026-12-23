import * as THREE from 'three'
import type { DioramaRect } from '../../../../shared/team-scene/team-diorama-layout'

type PxRect = { x0: number; x1: number; y0: number; y1: number }
const meets = (a: PxRect, b: PxRect) => a.x0 < b.x1 && b.x0 < a.x1 && a.y0 < b.y1 && b.y0 < a.y1

/** A corner an island chip may hang under (`below`) or stand over, in the island's own frame. */
type Spot = { at: THREE.Vector3; below: boolean }

// Why in the sea around the island: kept legible at a 219 px panel, a chip on the island's left
// corner covered the lead and its members (ORCA-1561).
/** Where the chip of the island `rect` may go: under its front corner, else over its back one. */
export function dioramaChipSpots(rect: DioramaRect): Spot[] {
  return [
    { at: new THREE.Vector3(rect.x + rect.hw + 0.35, -0.4, rect.z + rect.hd + 0.35), below: true },
    { at: new THREE.Vector3(rect.x - rect.hw - 0.35, 0.4, rect.z - rect.hd - 0.35), below: false }
  ]
}

/** Where a chip `w` wide may start so it still reaches `x`: centred first, then nearest to it. */
function startsAround(x: number, w: number, taken: readonly PxRect[], width: number): number[] {
  const edges = [0, width - w, ...taken.flatMap((t) => [t.x1 + 1, t.x0 - w - 1])]
  const fit = edges.filter((x0) => x0 >= x - w && x0 <= x)
  return [x - w / 2, ...fit.sort((a, b) => Math.abs(a - (x - w / 2)) - Math.abs(b - (x - w / 2)))]
}

/**
 * Hangs each chip, in order, at its first spot where it lies inside the frame, below the `covered`
 * px band at its top, and clear of every figure in `bodies` and of the chips placed before it,
 * sliding along the spot's corner to find room; a chip with no such spot is hidden. Run after the
 * chips are sized and the camera aimed.
 */
export function placeDioramaChips(
  chips: readonly { sprite: THREE.Sprite; spots: readonly Spot[] }[],
  bodies: readonly { feet: THREE.Vector3; tall: number }[],
  camera: THREE.OrthographicCamera,
  size: { width: number; height: number },
  covered: number
): void {
  camera.updateMatrixWorld()
  const pxPerUnit = size.width / ((camera.right - camera.left) / camera.zoom)
  const toPx = (p: THREE.Vector3) => {
    const n = p.clone().project(camera)
    return [((n.x + 1) / 2) * size.width, ((1 - n.y) / 2) * size.height] as const
  }
  const taken: PxRect[] = bodies.map(({ feet, tall }) => {
    const [x, y] = toPx(feet)
    const [, top] = toPx(feet.clone().setY(feet.y + tall))
    const half = 0.4 * pxPerUnit
    return { x0: x - half, x1: x + half, y0: top, y1: y }
  })
  const clear = (r: PxRect) =>
    r.x0 >= 0 &&
    r.x1 <= size.width &&
    r.y0 >= covered &&
    r.y1 <= size.height &&
    !taken.some((t) => meets(t, r))
  for (const { sprite, spots } of chips) {
    const w = sprite.scale.x * pxPerUnit
    const h = sprite.scale.y * pxPerUnit
    sprite.visible = false
    const last = sprite.userData.chipAt as { spot: Spot; cx: number } | undefined
    // Why the last spot first: a member walking by must not make the chip jump about.
    const order = last ? [last.spot, ...spots.filter((s) => s !== last.spot)] : spots
    for (const spot of order) {
      // Why through the parent: an island's group rises into place as its machine joins.
      const [x, y] = toPx(sprite.parent ? sprite.parent.localToWorld(spot.at.clone()) : spot.at)
      const y0 = spot.below ? y : y - h
      const kept = last?.spot === spot ? [x - last.cx * w] : []
      const x0 = [...kept, ...startsAround(x, w, taken, size.width)].find((x0) =>
        clear({ x0, x1: x0 + w, y0, y1: y0 + h })
      )
      if (x0 !== undefined) {
        taken.push({ x0, x1: x0 + w, y0, y1: y0 + h })
        sprite.visible = true
        sprite.userData.chipAt = { spot, cx: (x - x0) / w }
        sprite.center.set((x - x0) / w, spot.below ? 1 : 0)
        sprite.position.copy(spot.at)
        break
      }
    }
  }
}

/**
 * Lowers a chip that hangs up from its anchor until its top clears the `covered` px band, where
 * the camera buttons sit; `home` is where it hangs when there is room (owner, ORCA-1692).
 */
export function keepDioramaChipUnderBand(
  sprite: THREE.Sprite,
  home: THREE.Vector3,
  camera: THREE.OrthographicCamera,
  height: number,
  covered: number
): void {
  sprite.position.copy(home)
  if (covered <= 0 || !sprite.visible) {
    return
  }
  camera.updateMatrixWorld()
  const yOf = (p: THREE.Vector3) => ((1 - p.clone().project(camera).y) / 2) * height
  const top = home.clone().setY(home.y + sprite.scale.y * (1 - sprite.center.y))
  const pxPerY = yOf(home) - yOf(home.clone().setY(home.y + 1))
  const over = covered - yOf(top)
  if (over > 0 && pxPerY > 0) {
    sprite.position.y = home.y - over / pxPerY
  }
}

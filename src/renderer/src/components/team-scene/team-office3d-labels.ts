import * as THREE from 'three'
import {
  OFFICE3D_DEPTH,
  type Office3dFloor
} from '../../../../shared/team-scene/team-office3d-layout'
import { dioramaChip, dioramaChipScale } from './team-diorama-fx'

const MAX_NAME = 14
/** The shortest a cut name gets: three letters and the ellipsis. */
const MIN_NAME = 4
/** The gap a chip keeps from the frame's edges and its floor's wing, as a share of the frame. */
const FRAME_MARGIN = 0.03

/** The floor's chip text: its machine and desks used, or that it cannot be reached. */
export function office3dLabelOf(
  floor: Pick<Office3dFloor, 'lead' | 'name' | 'reachable' | 'used' | 'seats' | 'lobby'>,
  words: { thisMachine: string; offline: string; lobby?: string },
  maxName = MAX_NAME
): string {
  // The shared ground floor has no machine and no desks to count.
  if (floor.lobby) {
    return words.lobby ?? 'Lobby'
  }
  const raw = floor.lead && !floor.name ? words.thisMachine : floor.name
  // Why cut the name, never the count: the count is what says whether the machine is full.
  const name = raw.length > maxName ? `${raw.slice(0, maxName - 1)}…` : raw
  return floor.reachable
    ? `${name} · ${floor.used}/${floor.seats.length}`
    : `${name} · ${words.offline}`
}

type WingSpan = { left: number; top: number; bottom: number }

/** Where `wing` lies on screen: its left edge and its top and bottom, along the camera's axes. */
function wingSpanOf(wing: THREE.Box3, right: THREE.Vector3, up: THREE.Vector3): WingSpan {
  const span = { left: Infinity, top: -Infinity, bottom: Infinity }
  const corner = new THREE.Vector3()
  for (const x of [wing.min.x, wing.max.x]) {
    for (const y of [wing.min.y, wing.max.y]) {
      for (const z of [wing.min.z, wing.max.z]) {
        corner.set(x, y, z)
        span.left = Math.min(span.left, corner.dot(right))
        span.top = Math.max(span.top, corner.dot(up))
        span.bottom = Math.min(span.bottom, corner.dot(up))
      }
    }
  }
  return span
}

/**
 * How far left a chip `w` x `h` with its top-left at (`left`, `top`) moves so it ends before its
 * floor's wing, or 0 when they do not meet. Why: kept legible over the whole building, a chip
 * reached the lead's office and hid the lead and its asker (ORCA-1358).
 */
function clearOfWing(
  wing: WingSpan | undefined,
  [left, top]: readonly [number, number],
  [w, h]: readonly [number, number],
  margin: number
): number {
  if (!wing) {
    return 0
  }
  const over = left + w - (wing.left - margin)
  const meets = top > wing.bottom && top - h < wing.top
  return meets && over > 0 ? -over : 0
}

const disposeChip = (chip: THREE.Sprite) => {
  chip.material.map?.dispose()
  chip.material.dispose()
}

/**
 * The floor's chip with its top-left at `at`. When, kept legible over the whole building (`camera`
 * at zoom 1, `pxPerUnit` there), it cannot end before `wing` inside the frame, its name is cut
 * until it does: at a 219 px panel "This computer · 7/7" covered the asker at the lead's desk.
 */
export function office3dFloorChip(
  floor: Parameters<typeof office3dLabelOf>[0],
  words: Parameters<typeof office3dLabelOf>[1],
  args: {
    at: THREE.Vector3
    wing: THREE.Box3 | null
    camera: THREE.OrthographicCamera
    pxPerUnit: number
  }
): THREE.Sprite {
  const { at, camera, pxPerUnit } = args
  const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0)
  const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1)
  const wing = args.wing ? wingSpanOf(args.wing, right, up) : undefined
  const margin = Math.min(camera.right, camera.top) * FRAME_MARGIN
  const frameLeft = camera.position.dot(right) + camera.left + margin
  const corner = [at.dot(right), at.dot(up)] as const
  const fits = (chip: THREE.Sprite) => {
    const size = dioramaChipScale(pxPerUnit, chip.scale.x / chip.scale.y)
    return corner[0] + clearOfWing(wing, corner, size, margin) >= frameLeft
  }
  let text = office3dLabelOf(floor, words)
  let chip = dioramaChip(text)
  for (let max = MAX_NAME - 1; wing && max >= MIN_NAME && !fits(chip); max--) {
    const shorter = office3dLabelOf(floor, words, max)
    if (shorter !== text) {
      disposeChip(chip)
      text = shorter
      chip = dioramaChip(text)
    }
  }
  chip.userData.wing = args.wing ?? undefined
  return chip
}

/**
 * Every floor's chip, hung from its slab's front edge: above it, a chip kept legible at 219 px
 * covered the row. `camera` frames the whole building at zoom 1, with `pxPerUnit` there.
 */
export function office3dFloorChips(
  floors: readonly { floor: Office3dFloor; wing: THREE.Box3 | null }[],
  words: Parameters<typeof office3dLabelOf>[1],
  camera: THREE.OrthographicCamera,
  pxPerUnit: number
): THREE.Sprite[] {
  return floors.map(({ floor, wing }) => {
    const at = new THREE.Vector3(0.4, floor.y - 0.8, OFFICE3D_DEPTH + 0.4)
    const chip = office3dFloorChip(floor, words, { at, wing, camera, pxPerUnit })
    chip.center.set(0, 1)
    chip.position.copy(at)
    return chip
  })
}

/**
 * Slides each floor chip back inside the camera's frame, along the screen's right and up, so no
 * chip is cut by the band's edge: following the lead, the frame shows only part of the building,
 * and a chip hung from a slab can fall outside it (owner, 410 x 760 panel). The frame's top
 * `covered` world units are the camera buttons': a chip there went under Follow the lead
 * (ORCA-1561).
 */
export function keepOffice3dChipsInFrame(
  chips: readonly THREE.Sprite[],
  camera: THREE.OrthographicCamera,
  covered = 0,
  seated: readonly THREE.Object3D[] = []
): void {
  const right = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 0)
  const up = new THREE.Vector3().setFromMatrixColumn(camera.matrixWorld, 1)
  const halfW = camera.right / camera.zoom
  const halfH = camera.top / camera.zoom
  const cx = camera.position.dot(right)
  const cy = camera.position.dot(up)
  const margin = Math.min(halfW, halfH) * FRAME_MARGIN
  const into = (lo: number, size: number, min: number, max: number) =>
    size > max - min ? min - lo : lo < min ? min - lo : lo + size > max ? max - (lo + size) : 0
  for (const chip of chips) {
    const base = (chip.userData.base as THREE.Vector3 | undefined) ?? chip.position.clone()
    chip.userData.base = base
    // Anchored at its top-left corner (center 0, 1): it spans right and down from there.
    const [at, top] = [base.dot(right), base.dot(up)]
    const wing = chip.userData.wing as THREE.Box3 | undefined
    const span = wing ? wingSpanOf(wing, right, up) : undefined
    const left = at + clearOfWing(span, [at, top], [chip.scale.x, chip.scale.y], margin)
    const dx = left - at + into(left, chip.scale.x, cx - halfW + margin, cx + halfW - margin)
    const dy = into(
      top - chip.scale.y,
      chip.scale.y,
      cy - halfH + margin,
      cy + halfH - margin - covered
    )
    // Why hidden, not moved up or down: its floor is out of frame, and two floors' chips slid to
    // one edge landed on each other.
    chip.visible = Math.abs(dy) < 1e-6
    // Why below the row: slid to a 219 px frame's left edge, a cut chip covered two seated members
    // when following (ORCA-1561); under them it still names their floor, else it is hidden.
    const x0 = at + dx
    const low = lowestUnder(seated, [x0, x0 + chip.scale.x], [top - chip.scale.y, top], right, up)
    const drop = low === null ? 0 : top - (low - margin)
    if (drop > 0 && top - drop - chip.scale.y < cy - halfH + margin) {
      chip.visible = false
    }
    chip.position.copy(base).addScaledVector(right, dx).addScaledVector(up, -Math.max(0, drop))
  }
}

/**
 * The lowest bottom edge, along `up`, of the seated figures whose screen box meets the span
 * `xs` x `ys`, following each one it reaches down; null when none meets it.
 */
function lowestUnder(
  seated: readonly THREE.Object3D[],
  xs: readonly [number, number],
  ys: readonly [number, number],
  right: THREE.Vector3,
  up: THREE.Vector3
): number | null {
  const boxes = seated.map((f) => {
    const b = new THREE.Box3().setFromObject(f)
    const pts = [b.min.x, b.max.x].flatMap((x) =>
      [b.min.y, b.max.y].flatMap((y) => [b.min.z, b.max.z].map((z) => new THREE.Vector3(x, y, z)))
    )
    const rs = pts.map((p) => p.dot(right))
    const us = pts.map((p) => p.dot(up))
    return { r: [Math.min(...rs), Math.max(...rs)], u: [Math.min(...us), Math.max(...us)] }
  })
  let [top, bottom] = [ys[1], ys[0]]
  let low: number | null = null
  for (let moved = true; moved; ) {
    moved = false
    for (const b of boxes) {
      const meets = b.r[0] < xs[1] && xs[0] < b.r[1] && b.u[0] < top && bottom < b.u[1]
      if (meets && (low === null || b.u[0] < low)) {
        low = b.u[0]
        top = low
        bottom = low - (ys[1] - ys[0])
        moved = true
      }
    }
  }
  return low
}

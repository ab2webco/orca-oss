import * as THREE from 'three'
import {
  OFFICE3D_DEPTH,
  type Office3dFloor
} from '../../../../shared/team-scene/team-office3d-layout'
import { dioramaChip } from './team-diorama-fx'

// Why a floor of its own: a chip sized in world units shrank with the building, so at a 219 px
// panel the floor names could not be read (owner, ORCA-1302).

/** The smallest a floor's chip is drawn on screen, in CSS px tall; ~12 px text in it. */
export const OFFICE3D_LABEL_MIN_PX = 20
/** The chip's height in world units at the default zoom, as the diorama's island chips. */
const CHIP_UNITS = 0.62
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

/**
 * The chip's world scale so it is never under `OFFICE3D_LABEL_MIN_PX` on screen. `pxPerUnit` is
 * how many CSS px one world unit takes at the camera's zoom; `aspect` is the chip's width/height.
 */
export function office3dLabelScale(pxPerUnit: number, aspect: number): [number, number] {
  const h = Math.max(CHIP_UNITS, OFFICE3D_LABEL_MIN_PX / Math.max(pxPerUnit, 1e-6))
  return [h * aspect, h]
}

/** Keeps `chip` legible for the camera's current px per world unit. */
export function keepOffice3dLabelLegible(chip: THREE.Sprite, pxPerUnit: number): void {
  const aspect = chip.userData.aspect ?? chip.scale.x / chip.scale.y
  chip.userData.aspect = aspect
  const [w, h] = office3dLabelScale(pxPerUnit, aspect)
  chip.scale.set(w, h, 1)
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
    const size = office3dLabelScale(pxPerUnit, chip.scale.x / chip.scale.y)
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
 * and a chip hung from a slab can fall outside it (owner, 410 x 760 panel).
 */
export function keepOffice3dChipsInFrame(
  chips: readonly THREE.Sprite[],
  camera: THREE.OrthographicCamera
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
    const dy = into(top - chip.scale.y, chip.scale.y, cy - halfH + margin, cy + halfH - margin)
    // Why hidden, not moved up or down: its floor is out of frame, and two floors' chips slid to
    // one edge landed on each other.
    chip.visible = Math.abs(dy) < 1e-6
    chip.position.copy(base).addScaledVector(right, dx)
  }
}

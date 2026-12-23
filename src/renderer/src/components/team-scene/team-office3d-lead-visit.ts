import * as THREE from 'three'
import type {
  Office3dHoldNote,
  Office3dRound
} from '../../../../shared/team-scene/team-office3d-trip'
import type { DioramaFigure } from './team-diorama-figures'

/** Where the lead's line goes while it talks to a member, and for whom and why. */
export type Office3dLeadSays = {
  key: string
  reason: Office3dHoldNote['reason']
  x: number
  top: number
  feet: number
  /** The visited member's face on screen, which the line keeps clear of (owner, ORCA-1692). */
  face: { left: number; top: number; width: number; height: number }
}

// Why turn and turn about: the lead speaks, then the member answers, so the visit reads as an
// exchange and not a figure standing by a desk (owner, ORCA-1692).
const TURN = 1.2
// Why how far round: a seated member faces its desk; turning all the way would put its back to us.
const TURN_TOWARD = 0.7
const FOLDER = 0xd9b26a
const FACE_GRID = 16
const FACE_PAD = 10

/**
 * The lead's visit to a member's desk in the 3D Office: its line, the member turning to answer, and
 * for a new member the folder passing from the lead's hand to the member's halfway through.
 */
export function office3dLeadVisit(args: {
  world: THREE.Object3D
  lead: DioramaFigure
  round: Office3dRound
  members: ReadonlyMap<string, DioramaFigure>
}): {
  tick: (t: number) => void
  says: (camera: THREE.Camera, size: { width: number; height: number }) => Office3dLeadSays | null
} {
  const { lead, round, members } = args
  const folder = new THREE.Mesh(
    new THREE.BoxGeometry(0.3, 0.03, 0.22),
    new THREE.MeshLambertMaterial({ color: FOLDER })
  )
  folder.name = 'office3d-folder'
  folder.visible = false
  args.world.add(folder)
  let note: Office3dHoldNote | null = null
  const hold = (arm: THREE.Object3D) => {
    arm.rotation.set(-1.25, 0, 0)
    arm.add(folder)
    folder.position.set(0, -0.42, 0.06)
    folder.visible = true
  }
  const tick = (t: number) => {
    const step = round.steps.find((s) => t >= s.start && t < s.start + s.dur)
    note = step?.kind === 'hold' && step.note ? step.note : null
    folder.visible = false
    const member = note ? members.get(note.key) : undefined
    if (!step || !note || !member) {
      return
    }
    const p = lead.g.position
    const m = member.g.position
    const toward = Math.atan2(p.x - m.x, p.z - m.z)
    const facing = Math.PI + Math.atan2(Math.sin(toward - Math.PI), Math.cos(toward - Math.PI))
    member.g.rotation.y = Math.PI + (facing - Math.PI) * TURN_TOWARD
    lead.g.rotation.y = Math.atan2(m.x - p.x, m.z - p.z)
    const k = (t - step.start) / step.dur
    if (note.reason === 'joined') {
      hold(k < 0.5 ? lead.arms[1]! : member.arms[0]!)
      return
    }
    const answering = Math.floor((t - step.start) / TURN) % 2 === 1
    if (answering) {
      lead.arms[1]!.rotation.set(0, 0, 0)
      member.arms[0]!.rotation.set(-1 - Math.abs(Math.sin(t * 4)) * 0.4, 0, 0.2)
      member.head.rotation.x = Math.sin(t * 5) * 0.12
    }
  }
  const head = new THREE.Vector3()
  let held: { key: string; face: Office3dLeadSays['face'] } | null = null
  const says = (camera: THREE.Camera, size: { width: number; height: number }) => {
    if (!note || !lead.g.visible) {
      return null
    }
    lead.g.updateMatrixWorld(true)
    const top = lead.head
      .getWorldPosition(head)
      .setY(head.y + 0.45 * lead.g.scale.y)
      .project(camera)
    const feet = lead.g.getWorldPosition(new THREE.Vector3()).project(camera)
    if (Math.abs(feet.x) > 1 || Math.abs(feet.y) > 1) {
      return null
    }
    const yOf = (ndc: number) => Math.round(((1 - ndc) / 2) * size.height)
    const xOf = (ndc: number) => Math.round(((ndc + 1) / 2) * size.width)
    const member = members.get(note.key)
    const box = new THREE.Box3()
    if (member) {
      member.g.updateMatrixWorld(true)
      box.setFromObject(member.head)
    }
    const corners = box.isEmpty()
      ? []
      : [box.min, box.max].flatMap((a) =>
          [box.min, box.max].flatMap((b) =>
            [box.min, box.max].map((c) => new THREE.Vector3(a.x, b.y, c.z).project(camera))
          )
        )
    const xs = corners.map((c) => xOf(c.x))
    const ys = corners.map((c) => yOf(c.y))
    // Why held while the face stays inside it: the answering member nods, and a face box that
    // moved, even between two grid cells, re-keyed the line, rendering it again and flickering
    // crowded camera buttons (delta review R4). Padded and snapped outward, so it still covers it.
    const raw =
      corners.length > 0
        ? { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) }
        : null
    const kept =
      raw &&
      held &&
      held.key === note.key &&
      raw.x0 >= held.face.left &&
      raw.y0 >= held.face.top &&
      raw.x1 <= held.face.left + held.face.width &&
      raw.y1 <= held.face.top + held.face.height
    if (raw && !kept) {
      const lo = (v: number) => Math.floor((v - FACE_PAD) / FACE_GRID) * FACE_GRID
      const hi = (v: number) => Math.ceil((v + FACE_PAD) / FACE_GRID) * FACE_GRID
      held = {
        key: note.key,
        face: {
          left: lo(raw.x0),
          top: lo(raw.y0),
          width: hi(raw.x1) - lo(raw.x0),
          height: hi(raw.y1) - lo(raw.y0)
        }
      }
    }
    const face = raw && held ? held.face : { left: 0, top: 0, width: 0, height: 0 }
    return {
      face,
      key: note.key,
      reason: note.reason,
      x: Math.round(((top.x + 1) / 2) * size.width),
      top: yOf(top.y),
      feet: yOf(feet.y)
    }
  }
  return { tick, says }
}

import { FIGURES_LEAD_LOOK } from '../../../../shared/team-scene/team-scene-member-looks'
import type * as THREE from 'three'
import { scene3dHeadOf } from './team-scene3d-head'
import { dioramaAskerOf, type DioramaCue } from '../../../../shared/team-scene/team-diorama-cues'
import {
  dioramaBoatRowsOf,
  type DioramaBoatAway
} from '../../../../shared/team-scene/team-diorama-boat-turns'
import type { DioramaLayout, DioramaPoint } from '../../../../shared/team-scene/team-diorama-layout'
import { dioramaBoatAt, dioramaLeadAt } from '../../../../shared/team-scene/team-diorama-lead-at'
import {
  type DioramaLeadRound,
  type DioramaLeadTrip,
  type DioramaPace,
  dioramaLeadRoundOf
} from '../../../../shared/team-scene/team-diorama-lead-round'
import { dioramaWaterGrid } from '../../../../shared/team-scene/team-diorama-nav'
import { dioramaRoadNet } from '../../../../shared/team-scene/team-diorama-roads'
import type { TeamSceneInput } from '../../../../shared/team-scene/team-scene-types'
import { DIORAMA_BOAT_DECK, DIORAMA_BOAT_SEAT, dioramaBoat } from './team-diorama-boats'
import { dioramaFigure, type DioramaFigure } from './team-diorama-figures'
import type { DioramaKit } from './team-diorama-kit'
import { dioramaMage } from './team-diorama-mage'
import { DIORAMA_SIT_LIFT, poseDioramaFigure } from './team-diorama-poses'

/** Seconds its line shows once it reaches a member who asked; at least as long as the Office's. */
const LINE_SECONDS = 4.5

const tripOf = (cues: readonly DioramaCue[], asker: string | null): DioramaLeadTrip => {
  const attend = cues.find((c) => c.kind === 'attend')
  const was = attend?.before
  const before = was ? { from: was.from || null, to: was.key || null, start: was.start } : undefined
  return attend
    ? { from: attend.from || null, to: attend.key || null, start: attend.start, before }
    : { from: asker, to: asker, start: 0 }
}

/** The lead at the castle, or on its way to the member who asks and standing by it; roads and water. */
export function dioramaLeadActor(
  k: DioramaKit,
  world: THREE.Object3D,
  args: {
    layout: DioramaLayout
    input: TeamSceneInput
    /** The read's cues: its `attend` cue is the lead's trip; without one (reduced motion) it stands. */
    cues: readonly DioramaCue[]
    lite: boolean
    pace: DioramaPace
    /** Where each member stands on its plot, so the lead talks to it there. */
    stands?: ReadonlyMap<string, DioramaPoint>
    /** When the steward, set out first, has a column's boat away: the lead waits for it. */
    boatAway?: readonly DioramaBoatAway[]
  }
): {
  figure: DioramaFigure
  tick: (t: number) => void
  /** The height of what it rests on: the ground, or the boat's deck while it rows. */
  ground: () => number
  /** Its trip, so the steward takes turns with it for each column's boat. */
  round: DioramaLeadRound
  /** The steward's rows: each boat is drawn where whoever last rowed it left it. */
  shareBoats: (rows: DioramaLeadRound) => void
  /** Its line for the first seconds by a member who asked, with the member's key. */
  says: (
    camera: THREE.Camera,
    size: { width: number; height: number }
  ) => { key: string; x: number; top: number; feet: number } | null
} {
  const { layout, input } = args
  const lead = dioramaFigure(k, FIGURES_LEAD_LOOK, { lead: true, lite: args.lite })
  world.add(lead.g)
  const leadScale = lead.g.scale.x
  const trip = tripOf(args.cues, dioramaAskerOf(input, layout))
  const round = dioramaLeadRoundOf({
    layout,
    roads: dioramaRoadNet(layout),
    water: dioramaWaterGrid(layout),
    trip,
    pace: args.pace,
    stands: args.stands,
    boatAway: args.boatAway
  })
  const boats = Object.entries(layout.homeDocks).map(([column, dock]) => ({
    column: Number(column),
    home: dock.boat,
    boat: dioramaBoat(k, world)
  }))
  const mage = args.pace === 'direct' ? dioramaMage(k, world, round, args.lite) : null
  let yaw = 0
  let ground = 0
  let lastT: number | null = null
  let rows = round
  const shareBoats = (other: DioramaLeadRound) => {
    rows = dioramaBoatRowsOf(round, [other])
  }
  const tick = (t: number) => {
    mage?.(t)
    for (const b of boats) {
      const at = dioramaBoatAt(rows, b.column, b.home, t)
      b.boat.place(at.at, at.heading, t, at.moving)
    }
    const at = dioramaLeadAt(round, t)
    lead.g.position.x = at.at[0]
    lead.g.position.z = at.at[1]
    lead.g.scale.setScalar(leadScale * at.blink)
    // Why eased: it steps down onto the deck, then sits from standing there to its seat (ORCA-1550).
    ground = at.aboard * DIORAMA_BOAT_DECK
    const standing = ground - DIORAMA_SIT_LIFT * lead.g.scale.y
    lead.baseY = at.pose === 'sit' ? standing + (DIORAMA_BOAT_SEAT - standing) * at.seat : ground
    // Why eased: a snapped turn reads as a jump; it turns toward its heading over a few frames.
    if (at.heading && Math.hypot(at.heading[0], at.heading[1]) > 1e-6) {
      const goal = Math.atan2(at.heading[0], at.heading[1])
      const dt = lastT === null ? 1 : Math.min(0.1, Math.max(0, t - lastT))
      yaw += (((goal - yaw + Math.PI * 3) % (Math.PI * 2)) - Math.PI) * Math.min(1, dt * 7)
      lead.g.rotation.y = yaw
    }
    lastT = t
    poseDioramaFigure(lead, at.pose === 'talk' ? 'talk' : at.pose, t)
  }
  // Why a few seconds: it stays by the asker for good, and its words are for when it arrives.
  const arrived = round.steps.at(-1)!
  const speaking = { from: arrived.start, to: arrived.start + LINE_SECONDS }
  let now = -Infinity
  const said = (camera: THREE.Camera, size: { width: number; height: number }) => {
    const key = trip.to
    if (!key || arrived.kind !== 'hold' || arrived.pose !== 'talk') {
      return null
    }
    if (now < speaking.from || now >= speaking.to) {
      return null
    }
    const at = scene3dHeadOf(lead, camera, size)
    return at ? { key, ...at } : null
  }
  const ticked = (t: number) => {
    now = t
    tick(t)
  }
  return { figure: lead, tick: ticked, ground: () => ground, round, shareBoats, says: said }
}

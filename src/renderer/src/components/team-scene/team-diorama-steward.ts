import * as THREE from 'three'
import type { DioramaLayout, DioramaPoint } from '../../../../shared/team-scene/team-diorama-layout'
import { dioramaBoatAwayOf } from '../../../../shared/team-scene/team-diorama-boat-turns'
import { dioramaLeadAt } from '../../../../shared/team-scene/team-diorama-lead-at'
import type {
  DioramaLeadRound,
  DioramaPace
} from '../../../../shared/team-scene/team-diorama-lead-round'
import { dioramaWalkGrid, dioramaWaterGrid } from '../../../../shared/team-scene/team-diorama-nav'
import { dioramaRoadNet } from '../../../../shared/team-scene/team-diorama-roads'
import { dioramaStewardTripsOf } from '../../../../shared/team-scene/team-diorama-steward-trips'
import { FIGURES_STEWARD_LOOK } from '../../../../shared/team-scene/team-scene-member-looks'
import type { Scene3dStewardVisits } from '../../../../shared/team-scene/team-scene3d-steward'
import type { TeamSceneStewardMove } from '../../../../shared/team-scene/team-scene-types'
import { DIORAMA_BOAT_DECK, DIORAMA_BOAT_SEAT } from './team-diorama-boats'
import { dioramaFigure, type DioramaFigure } from './team-diorama-figures'
import type { DioramaKit } from './team-diorama-kit'
import { DIORAMA_SIT_LIFT, poseDioramaFigure } from './team-diorama-poses'
import type { Scene3dStewardSays, Scene3dStewardWhere } from './team-scene3d-steward-says'

// Why front left of the gate: on the home island, off the lead's road and clear of Jev's tower.
const STEWARD_POST: DioramaPoint = [-3.6, 4.6]
const STEWARD_FACES: DioramaPoint = [0.4, 2.6]

/**
 * The Orca steward in Figures (ORCA-1386, owner ORCA-1692): busy at its post on the home island
 * while the team has one; for each move it walks, and rows the column's boat to another island, to the
 * member, shows its raise or lower with its line, and comes back the same way, at full size.
 */
export function dioramaSteward(
  kit: DioramaKit,
  world: THREE.Object3D,
  args: {
    layout: DioramaLayout
    visits: Scene3dStewardVisits
    pace: DioramaPace
    lite: boolean
    stands?: ReadonlyMap<string, DioramaPoint>
    /** The lead's trip, so the two take turns with each column's one boat. */
    lead: DioramaLeadRound
  }
): {
  figure: DioramaFigure
  tick: (t: number) => void
  says: (camera: THREE.Camera, size: { width: number; height: number }) => Scene3dStewardSays | null
  focus: () => THREE.Vector3 | null
  where: () => Scene3dStewardWhere
  /** The trip's current leg (walk, board, row, jump, tell, back), '' at its post. */
  leg: () => string
  /** 'open' while its boat is in the middle of a row, clear of both berths; '' otherwise. */
  water: () => string
  /** Its trips, whose rows move the boats the lead's actor draws. */
  round: DioramaLeadRound
} {
  const { layout, visits } = args
  const figure = dioramaFigure(kit, FIGURES_STEWARD_LOOK, { lite: args.lite })
  figure.g.name = 'diorama-steward'
  const scale = figure.g.scale.x
  world.add(figure.g)
  const home = layout.islands.find((isl) => isl.home)
  const post = home ? dioramaWalkGrid(layout).spot(STEWARD_POST) : null
  const roads = dioramaRoadNet(layout)
  const water = dioramaWaterGrid(layout)
  const leadEnd = args.lead.steps.at(-1)
  const leadSpots = leadEnd?.kind === 'hold' ? [leadEnd.at] : []
  const trips = post
    ? dioramaStewardTripsOf(
        visits.visits,
        {
          layout,
          roads,
          water,
          pace: args.pace,
          post,
          stands: args.stands,
          leadAway: dioramaBoatAwayOf(args.lead, layout),
          leadSpots,
          lead: args.lead
        },
        visits.readAt ?? -Infinity
      )
    : []
  const round = {
    steps: trips.flatMap((one) => one.round.steps).filter((s) => s.kind === 'row'),
    total: Infinity
  }
  let told: TeamSceneStewardMove | null = null
  let visiting = false
  let leg = ''
  let afloat = ''
  const head = new THREE.Vector3()
  const tick = (t: number) => {
    told = null
    const trip = trips.find((one) => t >= one.visit.start && t < one.end)
    visiting = trip !== undefined
    leg = ''
    afloat = ''
    figure.g.visible = post !== null
    if (!post) {
      return
    }
    figure.g.scale.setScalar(scale)
    if (!trip) {
      figure.g.position.set(post[0], 0, post[1])
      figure.baseY = 0
      figure.g.rotation.y = Math.atan2(STEWARD_FACES[0] - post[0], STEWARD_FACES[1] - post[1])
      poseDioramaFigure(figure, 'idle', t)
      // Busy at its post, noting on its clipboard, never idle in a passage (owner, ORCA-1692).
      figure.arms[1]!.rotation.set(-0.9 + Math.sin(t * 6) * 0.08, 0, -0.3)
      return
    }
    const at = dioramaLeadAt(trip.round, t)
    figure.g.position.set(at.at[0], 0, at.at[1])
    // Why the lead's boat heights: it steps down onto the deck and sits as the lead does.
    const ground = at.aboard * DIORAMA_BOAT_DECK
    const standing = ground - DIORAMA_SIT_LIFT * figure.g.scale.y
    figure.baseY = at.pose === 'sit' ? standing + (DIORAMA_BOAT_SEAT - standing) * at.seat : ground
    if (at.heading && Math.hypot(at.heading[0], at.heading[1]) > 1e-6) {
      figure.g.rotation.y = Math.atan2(at.heading[0], at.heading[1])
    }
    const telling = t >= trip.tell.start && t < trip.tell.start + trip.tell.dur
    const step = trip.round.steps.find((s) => t >= s.start && t < s.start + s.dur)
    leg = telling ? 'tell' : t >= trip.tell.start ? `back-${step?.kind ?? ''}` : (step?.kind ?? '')
    // Why the middle of the row: a still of the crossing taken as the row began showed the dock.
    const k = step?.kind === 'row' ? (t - step.start) / step.dur : -1
    afloat = k > 0.35 && k < 0.65 ? 'open' : ''
    poseDioramaFigure(figure, telling ? 'talk' : at.pose === 'talk' ? 'talk' : at.pose, t)
    if (telling) {
      told = trip.visit.move
      const arm: [number, number, number] =
        told.lift === 'raise'
          ? [0, 0, 2.45 + Math.sin(t * 2.4) * 0.1]
          : [-0.5, 0, 0.45 - Math.abs(Math.sin(t * 3)) * 0.2]
      figure.arms[1]!.rotation.set(...arm)
    }
  }
  const says = (camera: THREE.Camera, size: { width: number; height: number }) => {
    if (!told) {
      return null
    }
    figure.g.updateMatrixWorld(true)
    const p = figure.head
      .getWorldPosition(head)
      .setY(head.y + 0.45 * figure.g.scale.y)
      .project(camera)
    const yOf = (ndc: number) => Math.round(((1 - ndc) / 2) * size.height)
    const f = figure.g.getWorldPosition(new THREE.Vector3()).project(camera)
    return Math.abs(f.x) > 1 || Math.abs(f.y) > 1
      ? null
      : {
          move: told,
          x: Math.round(((p.x + 1) / 2) * size.width),
          top: yOf(p.y),
          feet: yOf(f.y)
        }
  }
  return {
    figure,
    tick,
    says,
    focus: () => (visiting ? figure.g.position : null),
    where: () => (visiting ? 'visit' : figure.g.visible ? 'post' : ''),
    leg: () => leg,
    water: () => afloat,
    round
  }
}

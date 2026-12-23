import * as THREE from 'three'
import type { DioramaPlotView } from '../../../../shared/team-scene/team-diorama-actions'
import type { DioramaCue } from '../../../../shared/team-scene/team-diorama-cues'
import type { DioramaLayout, DioramaPoint } from '../../../../shared/team-scene/team-diorama-layout'
import { dioramaWalkGrid } from '../../../../shared/team-scene/team-diorama-nav'
import type { DioramaPace } from '../../../../shared/team-scene/team-diorama-lead-round'
import type { TeamSceneInput } from '../../../../shared/team-scene/team-scene-types'
import type { TeamSceneStatusColors } from './team-scene-painter-marks'
import { dioramaAdvisor, DIORAMA_TOWER } from './team-diorama-advisor'
import { dioramaFitCamera, dioramaGrowFit } from './team-diorama-camera'
import { dioramaCast } from './team-diorama-cast'
import { dioramaCueEffects } from './team-diorama-cue-meshes'
import { placeDioramaChips } from './team-diorama-chips'
import { keepDioramaChipLegible } from './team-diorama-fx'
import { DAY, NIGHT, dioramaKit } from './team-diorama-kit'
import { dioramaLeadActor } from './team-diorama-lead-actor'
import {
  scene3dDrawOver,
  scene3dHoverMark,
  scene3dMarkOver,
  scene3dPick
} from './team-scene3d-pick'
import { dioramaRises } from './team-diorama-rise'
import { dioramaHomeProps } from './team-diorama-camp'
import { dioramaAim, dioramaFollow, dioramaSpanOf, type DioramaView } from './team-diorama-view'
import { dioramaWorld, type DioramaWords } from './team-diorama-world-meshes'
import { FIGURES_STEWARD_LOOK } from '../../../../shared/team-scene/team-scene-member-looks'
import type { Scene3dStewardVisits } from '../../../../shared/team-scene/team-scene3d-steward'
import { dioramaFigure, type DioramaFigure } from './team-diorama-figures'
import type { DioramaKit } from './team-diorama-kit'
import {
  scene3dStewardActor,
  type Scene3dStewardSays,
  type Scene3dStewardWhere
} from './team-scene3d-steward-actor'

export type DioramaStage = {
  height: number
  /** The height that fits the whole world at this width: the stage's default. */
  fitted: number
  draw: (t: number) => void
  dispose: () => void
  /** The figure under a canvas point: a member's pane key, `lead` or `advisor`. */
  pick: (at: { x: number; y: number }, size: { width: number; height: number }) => string | null
  /** Rings the figure a Team row points at (same keys); null clears it. */
  light: (key: string | null) => void
  /** The steward's line and where its head is, while it stands by a member. */
  steward: () => Scene3dStewardSays | null
  stewardWhere: () => Scene3dStewardWhere
}

/** The canvas's WebGL renderer, or null where WebGL does not open (hardware acceleration off). */
export function dioramaRenderer(
  canvas: HTMLCanvasElement,
  alpha = false
): THREE.WebGLRenderer | null {
  try {
    return new THREE.WebGLRenderer({ canvas, antialias: true, alpha })
  } catch {
    return null
  }
}

/** A client's caps on pixel ratio and shadow-map size; absent keeps the desktop's 2 and 2048. */
export type DioramaRenderLimits = { pixelRatio: number; shadowMap: number }

/** One read of the team as a lit world with its cast, its lead's round and the moments playing. */
export function dioramaStage(
  renderer: THREE.WebGLRenderer,
  args: {
    width: number
    dark: boolean
    status: TeamSceneStatusColors
    input: TeamSceneInput
    layout: DioramaLayout
    views: ReadonlyMap<string, DioramaPlotView>
    cues: readonly DioramaCue[]
    /** Low resources: flat figures, no shadows, one pixel per pixel. */
    lite: boolean
    pace: DioramaPace
    /** The camera, kept across reads: it follows the lead, frames everything, or stays put. */
    view: DioramaView
    /** The tallest the stage may be; the phone keeps its band short. */
    maxHeight?: number
    limits?: DioramaRenderLimits
    /** A taller stage the person dragged to; the world draws bigger in it. */
    height?: number
    /** The island chips' words; a client without them names only remote machines. */
    words?: DioramaWords
    /** The Orca steward's visits, kept across reads like the cues. */
    steward?: Scene3dStewardVisits
    /** How many px at the frame's top the camera buttons cover; following keeps clear of them. */
    covered?: number
  }
): DioramaStage {
  const { input, layout, views, cues } = args
  const { lite } = args
  const kit = dioramaKit(args.dark ? NIGHT : DAY, args.status)
  const scene = new THREE.Scene()
  const limits = args.limits ?? { pixelRatio: 2, shadowMap: 2048 }
  renderer.setPixelRatio(lite ? 1 : Math.min(window.devicePixelRatio || 1, limits.pixelRatio))
  renderer.shadowMap.enabled = !lite
  renderer.shadowMap.type = THREE.PCFSoftShadowMap
  renderer.setClearColor(kit.p.sea)
  // Why π: three r155+ lights are physical; the approved prototype's (r128) were π brighter.
  // Why raw: r128 took a light's hex as linear, unconverted; r170 converts it, which shades sides darker.
  const raw = (hex: number) => new THREE.Color().setHex(hex, THREE.LinearSRGBColorSpace)
  scene.add(
    new THREE.HemisphereLight(raw(kit.p.hemiSky), raw(kit.p.hemiGround), kit.p.hemi * Math.PI)
  )
  const sun = new THREE.DirectionalLight(raw(kit.p.sun), kit.p.sunI * Math.PI)
  sun.castShadow = !lite
  sun.shadow.mapSize.set(limits.shadowMap, limits.shadowMap)
  // Why a bias: without it thin decks and planks shade themselves in stripes that shimmer.
  sun.shadow.bias = -0.0006
  sun.shadow.normalBias = 0.02
  scene.add(sun, sun.target)
  const built = dioramaWorld(kit, layout, views, args.words)
  const world = built.world
  scene.add(world)

  const ticks = [...built.ticks, ...dioramaHomeProps(kit, world, lite)]
  const stands = new Map([...built.stands].map(([key, s]) => [key, s.at] as const))
  const lead = dioramaLeadActor(kit, world, { layout, input, cues, lite, pace: args.pace, stands })
  const cast = dioramaCast(kit, world, { layout, views, input, cues, lite, stands: built.stands })
  ticks.push(...dioramaRises(world, cues), lead.tick, ...cast.ticks)
  const advisor = input.advisor ? dioramaAdvisor(kit, world, cues, lite, input.advisor.line) : null
  if (advisor) {
    ticks.push(advisor.tick)
  }
  const bodies = new Map<string, DioramaFigure>([
    ['lead', lead.figure],
    ...(advisor ? [['advisor', advisor.figure] as const] : []),
    ...cast.figures
  ])
  const figures = new Map([...bodies].map(([key, f]) => [key, f.g] as const))
  const steward = args.steward
    ? dioramaSteward(kit, world, {
        layout,
        visits: args.steward,
        cast: cast.figures,
        lead: lead.figure.g,
        lite
      })
    : null
  ticks.push(...(steward ? [steward.tick] : []))
  if (steward) {
    figures.set('steward', steward.figure.g)
  }
  const mark = scene3dHoverMark(world, args.status.working)
  let lit: string | null = null
  const anchorOf = (key: string) => {
    const f = key === 'lead' ? lead.figure : cast.figures.get(key)
    return f ? f.g.position.clone() : null
  }
  ticks.push(
    ...dioramaCueEffects(
      kit,
      world,
      cues,
      anchorOf,
      advisor ? DIORAMA_TOWER.clone().setY(DIORAMA_TOWER.y + 1.3) : null
    )
  )

  const fitted = dioramaFitCamera(world, args.width, args.maxHeight)
  const fit = dioramaGrowFit(fitted, args.height ?? 0)
  renderer.setSize(args.width, fit.height, true)
  // The sun's shadow box covers the whole world, or shadows stop a few metres from the middle.
  const center = fit.ground.getCenter(new THREE.Vector3())
  const reach = fit.ground.getSize(new THREE.Vector3()).length() / 2 + 2
  sun.target.position.copy(center)
  sun.position.copy(center).add(new THREE.Vector3(-14, 26, 10))
  Object.assign(sun.shadow.camera, {
    left: -reach,
    right: reach,
    top: reach,
    bottom: -reach,
    near: 0.5,
    far: 40 + reach * 2
  })
  sun.shadow.camera.updateProjectionMatrix()

  // Following the lead keeps its island's members and, at home, Jev's tower in view below the
  // camera buttons: the tower stood at the follow frame's top edge, under them (ORCA-1561).
  const heights = new Map(
    [...bodies.values()].map(
      (f) => [f, new THREE.Box3().setFromObject(f.g).getSize(new THREE.Vector3()).y] as const
    )
  )
  const bodyOf = (f: DioramaFigure, at = f.g.position) => [
    at,
    at.clone().setY(at.y + (heights.get(f) ?? 0))
  ]
  const tower = advisor ? bodyOf(advisor.figure, DIORAMA_TOWER.clone()) : []
  const keeps = layout.islands.map((isl) => ({
    rect: isl.rect,
    figures: isl.plots.flatMap((p) => (p.key && cast.figures.get(p.key)) || []),
    tower: isl.home ? tower : []
  }))
  const follow = () => {
    // Why the steward first: while it visits, following frames it, as the Office does, or its line has no head to sit on.
    const visit = steward?.focus()
    if (visit) {
      const keep = dioramaSpanOf([visit.clone(), visit.clone().setY(visit.y + STEWARD_HEIGHT)])
      return dioramaFollow(fit, visit.clone(), keep, args.width, args.covered ?? 0)
    }
    const at = lead.figure.g.position
    const on = keeps.find(
      ({ rect }) => Math.abs(at.x - rect.x) <= rect.hw && Math.abs(at.z - rect.z) <= rect.hd
    )
    const members = (on?.figures ?? []).filter((f) => f.g.visible)
    const keep = dioramaSpanOf([
      ...bodyOf(lead.figure),
      ...members.flatMap((f) => bodyOf(f)),
      ...(on?.tower ?? [])
    ])
    return dioramaFollow(fit, at, keep, args.width, args.covered ?? 0)
  }
  const pxPerUnit = args.width / (fit.camera.right - fit.camera.left)

  return {
    height: fit.height,
    fitted: fitted.height,
    draw: (t) => {
      for (const tick of ticks) {
        tick(t)
      }
      const { aim, zoom } = follow()
      dioramaAim(args.view, fit, aim, args.width, t, zoom)
      for (const chip of built.chips) {
        keepDioramaChipLegible(chip.sprite, pxPerUnit * fit.camera.zoom)
      }
      const drawn = [...bodies.values()].filter((f) => f.g.visible)
      placeDioramaChips(
        built.chips,
        drawn.map((f) => ({ feet: f.g.position, tall: heights.get(f) ?? 0 })),
        fit.camera,
        { width: args.width, height: fit.height },
        args.covered ?? 0
      )
      // Why each frame: the lit figure may be walking.
      // Why not a hidden one: a member still arriving is not drawn, so its ring would float on ground.
      const f = lit ? figures.get(lit) : undefined
      const ground = lit === 'lead' ? lead.ground() : lit ? bodies.get(lit)?.baseY : undefined
      mark.place(f?.visible ? f : null, figures.values(), ground)
      renderer.render(scene, fit.camera)
      scene3dDrawOver(renderer, scene, fit.camera, mark.ring)
    },
    pick: (at, size) => scene3dPick(fit.camera, figures, at, size),
    light: (key) => {
      const was = lit ? figures.get(lit) : undefined
      if (was) {
        scene3dMarkOver(was, false)
      }
      lit = key
      const now = key ? figures.get(key) : undefined
      if (now) {
        scene3dMarkOver(now, true)
      }
    },
    steward: () => steward?.says(fit.camera, { width: args.width, height: fit.height }) ?? null,
    stewardWhere: () => steward?.where() ?? '',
    // Why the sun too: its shadow map lives outside the world, and leaked on every rebuild.
    dispose: () => {
      kit.dispose(world)
      sun.dispose()
    }
  }
}

// Why beside the member as the camera sees it: in front it hid the member, behind it was hidden.
const VIEW = new THREE.Vector2(1, 1).normalize()
const ASIDE = 1.1
const APPROACH = 2

const STEWARD_HEIGHT = 2
// Why front left of the gate: on the home island, off the lead's road and clear of Jev's tower.
const STEWARD_POST: DioramaPoint = [-3.6, 4.6]
const STEWARD_FACES: DioramaPoint = [0.4, 2.6]

/**
 * The Orca steward (ORCA-1386): at its post on the home island while the team has one, it walks
 * to a member there and back (ORCA-1692); to another island's member it walks up from behind.
 */
function dioramaSteward(
  kit: DioramaKit,
  world: THREE.Object3D,
  args: {
    layout: DioramaLayout
    visits: Scene3dStewardVisits
    cast: ReadonlyMap<string, DioramaFigure>
    lead: THREE.Object3D
    lite: boolean
  }
): ReturnType<typeof scene3dStewardActor> & { figure: DioramaFigure } {
  const { layout, cast } = args
  const figure = dioramaFigure(kit, FIGURES_STEWARD_LOOK, { lite: args.lite })
  world.add(figure.g)
  const walk = dioramaWalkGrid(layout)
  const home = layout.islands.find((isl) => isl.home)
  const post = home ? walk.spot(STEWARD_POST) : null
  // Why where the lead stood at this read: a lead walking past mid-visit must not flip its side.
  const leadAt = args.lead.position.clone()
  const actor = scene3dStewardActor(
    figure,
    args.visits,
    (key) => {
      const member = cast.get(key)?.g
      if (!member?.visible) {
        return null
      }
      const { x, z } = member.position
      // Why the lead's side: the camera keeps the lead in frame, and on the far side, by a member at
      // the 219 px frame's edge, the steward's line found no room (ORCA-1692).
      const toLead = (leadAt.x - x) * VIEW.y - (leadAt.z - z) * VIEW.x
      const side = toLead < 0 ? -1 : 1
      const shoulder = [x + side * VIEW.y * ASIDE, z - side * VIEW.x * ASIDE] as const
      const onHome = home?.plots.some((plot) => plot.key === key)
      const path = post && onHome ? walk.path(post, [shoulder[0], shoulder[1]]) : []
      if (path.length >= 2) {
        return { path, face: [x, z], y: 0, scale: 1, fromPost: true }
      }
      const from = [shoulder[0] - VIEW.x * APPROACH, shoulder[1] - VIEW.y * APPROACH] as const
      return { path: [from, shoulder], face: [x, z], y: 0, scale: 1 }
    },
    post ? { at: post, face: STEWARD_FACES, y: 0, scale: 1 } : null
  )
  return { ...actor, figure }
}

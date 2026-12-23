import type { DioramaPoint } from './team-diorama-layout'
import type { DioramaLeadStep } from './team-diorama-lead-round'
import { polyLengths, type DioramaGrid } from './team-diorama-nav'
import { DIORAMA_BODY_CLEAR, type DioramaRoadNet } from './team-diorama-roads'

// Why one builder: the lead and the steward walk the same roads, row the same water and step in
// and out of their boats the same way in Figures, each with its own boat (ORCA-1692).

const WALK = 1.8
const ROW = 1.5
/** A step into or out of the boat takes this long on top of its walk, and so does sitting down. */
const STEP_IN = 0.3
const SIT_DOWN = 0.6
const TALK_APART = 1.3
const TALK_FROM: DioramaPoint[] = [
  [0, 1.2],
  [0, 2],
  [1.4, 0],
  [-1.4, 0],
  [0, -1.4]
]
/** Further road spots around a member, nearest first, for when the five above would hide it. */
const TALK_RING: DioramaPoint[] = [1.6, 2.2, 2.8].flatMap((r) =>
  Array.from({ length: 16 }, (_, i): DioramaPoint => {
    const a = (i / 16) * Math.PI * 2
    return [r * Math.cos(a), r * Math.sin(a)]
  })
)

/** The camera's ground direction (team-diorama-camera's DIORAMA_VIEW): it looks from +x, +z. */
export const DIORAMA_VIEW_XZ: DioramaPoint = [1, 1]

/** Lays out one walker's steps from `start`: walks on the roads, rows, and boarding. */
export function dioramaTripOf(args: {
  roads: DioramaRoadNet
  water: DioramaGrid
  speed: number
  start: number
  /** Steps already laid out before this one, kept in front of the new ones. */
  steps?: DioramaLeadStep[]
}) {
  const { roads, water, speed } = args
  const steps: DioramaLeadStep[] = args.steps ?? []
  let t = args.start
  const push = (step: DioramaLeadStep) => {
    steps.push(step)
    t += step.dur
  }
  /** `exact`: from `from` itself and on to `to` itself, where the roads' route stops short of them. */
  const walk = (from: DioramaPoint, to: DioramaPoint, exact = false): DioramaPoint => {
    const route = roads.route(from, to)
    const same = (a: DioramaPoint, b: DioramaPoint) => a[0] === b[0] && a[1] === b[1]
    const pts = exact
      ? [
          ...(same(route[0]!, from) ? [] : [from]),
          ...route,
          ...(same(route.at(-1)!, to) ? [] : [to])
        ]
      : route
    const cum = polyLengths(pts)
    push({ kind: 'walk', pts, cum, start: t, dur: cum.at(-1)! / (WALK * speed) + 0.5 / speed })
    return pts.at(-1)!
  }
  // Why the moorings in place of the path's ends: the grid starts and ends at cell centres a bit
  // off them, so the lead stepped onto a boat that was not there; a stub to them turned it (ORCA-1550).
  const rowOf = (from: DioramaPoint, to: DioramaPoint) => {
    const pts = [from, ...water.path(from, to).slice(1, -1), to]
    const cum = polyLengths(pts)
    return { pts, cum, dur: cum.at(-1)! / (ROW * speed) + 1.2 / speed }
  }
  const row = (column: number, from: DioramaPoint, to: DioramaPoint) => {
    push({ kind: 'row', column, start: t, ...rowOf(from, to) })
  }
  const board = (dockEnd: DioramaPoint, boat: DioramaPoint, into: boolean) => {
    const walkDur = Math.hypot(boat[0] - dockEnd[0], boat[1] - dockEnd[1]) / (WALK * speed)
    const stepOf = (sitting: boolean) =>
      sitting
        ? { from: boat, to: boat, sitting, dur: SIT_DOWN / speed }
        : {
            from: into ? dockEnd : boat,
            to: into ? boat : dockEnd,
            sitting,
            dur: walkDur + STEP_IN / speed
          }
    for (const sitting of into ? [false, true] : [true, false]) {
      push({ kind: 'board', into, start: t, ...stepOf(sitting) })
    }
  }
  return { steps, push, walk, row, rowOf, board, now: () => t }
}

// Why apart and beside: the lead talks from the road a step away, never inside the member, never
// between the camera and it (it hid the asker, ORCA-1336), and never inside another member.
export const dioramaTalkSpotOf = (
  roads: DioramaRoadNet,
  stands: ReadonlyMap<string, DioramaPoint> | undefined,
  stand: DioramaPoint,
  key: string,
  /** Spots another walker already takes there, as the lead's beside the steward's. */
  taken: readonly DioramaPoint[] = []
): DioramaPoint => talkSpotOf(roads, stands, stand, key, taken, false)!

function talkSpotOf(
  roads: DioramaRoadNet,
  stands: ReadonlyMap<string, DioramaPoint> | undefined,
  stand: DioramaPoint,
  key: string,
  taken: readonly DioramaPoint[],
  clearOnly: boolean
): DioramaPoint | null {
  const others = [...[...(stands ?? [])].filter(([k]) => k !== key).map(([, at]) => at), ...taken]
  const spots = [
    ...TALK_FROM.map(([dx, dz]) => roads.on([stand[0] + dx, stand[1] + dz])),
    ...TALK_RING.map(([dx, dz]) => roads.on([stand[0] + dx, stand[1] + dz]))
  ]
  const away = (p: DioramaPoint, q: DioramaPoint) => Math.hypot(p[0] - q[0], p[1] - q[1])
  const shown = (p: DioramaPoint) => {
    const [dx, dz] = [p[0] - stand[0], p[1] - stand[1]]
    const [vx, vz] = DIORAMA_VIEW_XZ
    const side = Math.abs(dx * vz - dz * vx) / Math.hypot(vx, vz)
    return side >= DIORAMA_BODY_CLEAR || dx * vx + dz * vz <= 0
  }
  const fits = spots.filter(
    (p) =>
      away(p, stand) >= TALK_APART &&
      shown(p) &&
      others.every((o) => away(p, o) >= DIORAMA_BODY_CLEAR)
  )
  const best = [...fits].sort((p, q) => away(p, stand) - away(q, stand))[0]
  return clearOnly
    ? (best ?? null)
    : (best ?? spots.find((p) => away(p, stand) >= TALK_APART) ?? spots[0]!)
}

/** As dioramaTalkSpotOf, but null when every spot is taken or too close to another walker. */
export const dioramaClearTalkSpotOf = (
  roads: DioramaRoadNet,
  stands: ReadonlyMap<string, DioramaPoint> | undefined,
  stand: DioramaPoint,
  key: string,
  taken: readonly DioramaPoint[]
): DioramaPoint | null => talkSpotOf(roads, stands, stand, key, taken, true)

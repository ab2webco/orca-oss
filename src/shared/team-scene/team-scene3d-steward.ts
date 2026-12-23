import { teamSceneEventsBetween } from './team-scene-events'
import type { TeamSceneInput, TeamSceneStewardMove } from './team-scene-types'

// Why on the stage's clock, kept across reads: the 3D stages are rebuilt on every read of the team,
// and a visit under way must carry on; only a move made between two reads queues one (ORCA-1386).

/** Seconds the steward takes to walk from its post to the member, and back. */
export const SCENE3D_STEWARD_WALK = 2.4
/** Seconds it stands by the member and says why, as long as in the 2D scenes. */
export const SCENE3D_STEWARD_TELL = 3.2
const VISIT = 2 * SCENE3D_STEWARD_WALK + SCENE3D_STEWARD_TELL
// Why a few: moves ride a 30 s poll, so an older one waiting longer is no longer news.
const QUEUE_MAX = 3

export type Scene3dStewardVisit = {
  key: string
  move: TeamSceneStewardMove
  start: number
  /** When its trip ends, where a stage planned a longer one than the walk, as a crossing by boat. */
  end?: number
  /** In Figures, when it has its column's boat away, from setting out: the lead waits for it. */
  boat?: { column: number; start: number; end: number }
}
const endOf = (v: Scene3dStewardVisit): number => v.end ?? v.start + VISIT
export type Scene3dStewardVisits = {
  last: TeamSceneInput | null
  visits: Scene3dStewardVisit[]
  /** When the team was last read: a trip begun by then carries on unchanged. */
  readAt?: number
}

export const scene3dStewardVisits = (): Scene3dStewardVisits => ({ last: null, visits: [] })

/**
 * Reads the team at `now` (seconds): each move since the last read queues a visit after the one
 * under way. The first read has nothing to compare, so opening the panel queues none.
 */
export function scene3dStewardRead(
  state: Scene3dStewardVisits,
  input: TeamSceneInput,
  now: number
): void {
  const moves = teamSceneEventsBetween(state.last, input).flatMap((e) =>
    e.kind === 'stewarded' ? [{ key: e.key, move: e.move }] : []
  )
  state.last = input
  state.readAt = now
  // Why a dropped one left out: queued again as new, it came back at the next read.
  const live = state.visits.filter(
    (v) => endOf(v) > now && !(v.end !== undefined && v.end <= v.start)
  )
  const playing = live.filter((v) => v.start <= now)
  const waiting = [...live.filter((v) => v.start > now), ...moves].slice(-QUEUE_MAX)
  let start = Math.max(now, ...playing.map(endOf))
  state.visits = [...playing]
  for (const one of waiting) {
    state.visits.push({ key: one.key, move: one.move, start })
    start += VISIT
  }
}

export type Scene3dStewardAt = {
  visit: Scene3dStewardVisit
  stage: 'in' | 'tell' | 'out'
  /** How close it stands to the member: 0 where it appears, 1 at the member's shoulder. */
  reach: number
}

const ease = (x: number): number => {
  const k = Math.min(1, Math.max(0, x))
  return k * k * (3 - 2 * k)
}

/** The visit under way at `t`, where it is in it, or null between visits. */
export function scene3dStewardAt(state: Scene3dStewardVisits, t: number): Scene3dStewardAt | null {
  const visit = state.visits.find((v) => t >= v.start && t < v.start + VISIT)
  if (!visit) {
    return null
  }
  const d = t - visit.start
  if (d < SCENE3D_STEWARD_WALK) {
    return { visit, stage: 'in', reach: ease(d / SCENE3D_STEWARD_WALK) }
  }
  if (d < SCENE3D_STEWARD_WALK + SCENE3D_STEWARD_TELL) {
    return { visit, stage: 'tell', reach: 1 }
  }
  const out = (d - SCENE3D_STEWARD_WALK - SCENE3D_STEWARD_TELL) / SCENE3D_STEWARD_WALK
  return { visit, stage: 'out', reach: 1 - ease(out) }
}

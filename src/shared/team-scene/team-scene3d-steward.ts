import { teamSceneEventsBetween } from './team-scene-events'
import type { TeamSceneInput, TeamSceneStewardMove } from './team-scene-types'

// Why on the stage's clock, kept across reads: the 3D stages are rebuilt on every read of the team,
// and a visit under way must carry on; only a move made between two reads queues one (ORCA-1386).

/** Seconds the steward takes to walk to the member, and back out. */
export const SCENE3D_STEWARD_WALK = 1.6
/** Seconds it stands by the member and says why, as long as in the 2D scenes. */
export const SCENE3D_STEWARD_TELL = 3.2
const VISIT = 2 * SCENE3D_STEWARD_WALK + SCENE3D_STEWARD_TELL
// Why a few: moves ride a 30 s poll, so an older one waiting longer is no longer news.
const QUEUE_MAX = 3

export type Scene3dStewardVisit = { key: string; move: TeamSceneStewardMove; start: number }
export type Scene3dStewardVisits = {
  last: TeamSceneInput | null
  visits: Scene3dStewardVisit[]
  /** Moves the panel saw while no 3D scene read them, from when it saw them (`start`). */
  pending: Scene3dStewardVisit[]
}
type Visits = Scene3dStewardVisits

export const scene3dStewardVisits = (): Scene3dStewardVisits => ({
  last: null,
  visits: [],
  pending: []
})
// Why this long: past one poll of the team, a move is no longer news to a scene opened after it.
const FRESH = 30

const movesSince = (state: Visits, input: TeamSceneInput) => {
  const moves = teamSceneEventsBetween(state.last, input).flatMap((e) =>
    e.kind === 'stewarded' ? [{ key: e.key, move: e.move }] : []
  )
  state.last = input
  return moves
}

/** The panel's read at `now`, whatever scene it shows: a move keeps for a 3D scene opened next. */
export function scene3dStewardNote(state: Visits, input: TeamSceneInput, now: number): void {
  const moves = movesSince(state, input).map((one) => ({ ...one, start: now }))
  state.pending = [...state.pending, ...moves].slice(-QUEUE_MAX)
}

/**
 * Reads the team at `now` (seconds): each move since the last read queues a visit after the one
 * under way, after the moves the panel kept for it. Opening the panel queues none.
 */
export function scene3dStewardRead(state: Visits, input: TeamSceneInput, now: number): void {
  const moves = [...state.pending.filter((p) => p.start > now - FRESH), ...movesSince(state, input)]
  state.pending = []
  const live = state.visits.filter((v) => v.start + VISIT > now)
  const playing = live.filter((v) => v.start <= now)
  const waiting = [...live.filter((v) => v.start > now), ...moves].slice(-QUEUE_MAX)
  let start = Math.max(now, ...playing.map((v) => v.start + VISIT))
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

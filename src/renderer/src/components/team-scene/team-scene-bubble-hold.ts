import {
  layoutTeamSceneBubbles,
  type TeamSceneBubbleBox,
  type TeamSceneBubbleRequest,
  type TeamSceneRect
} from './team-scene-bubble-layout'

/** How long a yielding bubble's room must last before it comes back after giving its spot up. */
export const TEAM_SCENE_BUBBLE_HOLD_MS = 400

// Why under a bubble's width: no spot a walking speaker passes falls between two steps.
const PATH_STEP_PX = 8

/** Yielding bubbles kept off the stage, each with when its room came back (null while it has none). */
export type TeamSceneBubbleHeld = ReadonlyMap<string, number | null>

/** Whether `r` keeps its spot all the way while each speaker that does not yield walks to its heading. */
function roomLastsTheWalks(
  r: TeamSceneBubbleRequest,
  requests: readonly TeamSceneBubbleRequest[],
  scene: { width: number; height: number; top?: number },
  opts: { beside?: boolean; obstacles?: readonly TeamSceneRect[] }
): boolean {
  return requests.every((walker) => {
    const span = walker.yields ? 0 : (walker.anchor.heading ?? walker.anchor.x) - walker.anchor.x
    const steps = Math.floor(Math.abs(span) / PATH_STEP_PX)
    for (let i = 1; i <= steps; i++) {
      const x = walker.anchor.x + (span * i) / steps
      const moved = requests.map((o) => (o === walker ? { ...o, anchor: { ...o.anchor, x } } : o))
      if (!layoutTeamSceneBubbles(moved, scene, opts).some((box) => box.key === r.key)) {
        return false
      }
    }
    return true
  })
}

/**
 * Lays the bubbles out, keeping a yielding one that gave its spot to another bubble off the stage
 * until its room has lasted {@link TEAM_SCENE_BUBBLE_HOLD_MS}: a lead walking past by steps
 * otherwise flashed it back for a few frames between two drops (ORCA-1173). Its room counts only
 * while a walking speaker would leave it on the way to its heading: a lead that turned back took a
 * room that had just outlasted the hold, and the bubble flashed for 66 ms (ORCA-1628).
 */
export function layoutHeldTeamSceneBubbles(
  requests: readonly TeamSceneBubbleRequest[],
  scene: { width: number; height: number; top?: number },
  opts: { beside?: boolean; obstacles?: readonly TeamSceneRect[] },
  held: TeamSceneBubbleHeld,
  now: number
): { boxes: TeamSceneBubbleBox[]; held: TeamSceneBubbleHeld; recheckIn: number | null } {
  const all = layoutTeamSceneBubbles(requests, scene, opts)
  const next = new Map<string, number | null>()
  let recheckIn: number | null = null
  for (const r of requests) {
    if (!r.yields) {
      continue
    }
    if (!all.some((box) => box.key === r.key)) {
      // Why only a spot given to another bubble: one kept out by a tag or the stage shows once it fits (ORCA-1509).
      if (layoutTeamSceneBubbles([r], scene, opts).length > 0) {
        next.set(r.key, null)
      }
      continue
    }
    if (!held.has(r.key)) {
      continue
    }
    if (!roomLastsTheWalks(r, requests, scene, opts)) {
      next.set(r.key, null)
      continue
    }
    const since = held.get(r.key) ?? now
    const left = TEAM_SCENE_BUBBLE_HOLD_MS - (now - since)
    if (left > 0) {
      next.set(r.key, since)
      recheckIn = Math.min(recheckIn ?? left, left)
    }
  }
  const boxes =
    next.size === 0
      ? all
      : layoutTeamSceneBubbles(
          requests.filter((r) => !next.has(r.key)),
          scene,
          opts
        )
  return { boxes, held: next, recheckIn }
}

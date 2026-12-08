import {
  layoutTeamSceneBubbles,
  type TeamSceneBubbleBox,
  type TeamSceneBubbleRequest,
  type TeamSceneRect
} from './team-scene-bubble-layout'

/** How long a yielding bubble's room must last before it comes back after giving its spot up. */
export const TEAM_SCENE_BUBBLE_HOLD_MS = 400
/** How long a bubble back from its hold keeps its spot before it may yield again. */
export const TEAM_SCENE_BUBBLE_BACK_MS = 1000

/** The hold's state from one layout to the next. */
export type TeamSceneBubbleHeld = {
  /** Yielding bubbles kept off the stage, each with when its room came back (null while it has none). */
  off: ReadonlyMap<string, number | null>
  /** Bubbles back from their hold, each with when it came back. */
  back: ReadonlyMap<string, number>
}

export const TEAM_SCENE_BUBBLE_NONE_HELD: TeamSceneBubbleHeld = { off: new Map(), back: new Map() }

/**
 * Lays the bubbles out, keeping a yielding one that gave its spot to another bubble off the stage
 * until its room has lasted {@link TEAM_SCENE_BUBBLE_HOLD_MS}: a lead walking past by steps
 * otherwise flashed it back for a few frames between two drops (ORCA-1173). Once back, it keeps
 * its spot for {@link TEAM_SCENE_BUBBLE_BACK_MS} and the other bubbles give way: a lead turning back
 * through it, or its own line widening, took it off again 66 to 238 ms later (ORCA-1628).
 */
export function layoutHeldTeamSceneBubbles(
  requests: readonly TeamSceneBubbleRequest[],
  scene: { width: number; height: number; top?: number },
  opts: { beside?: boolean; obstacles?: readonly TeamSceneRect[] },
  held: TeamSceneBubbleHeld,
  now: number
): { boxes: TeamSceneBubbleBox[]; held: TeamSceneBubbleHeld; recheckIn: number | null } {
  const rechecks: number[] = []
  const kept = new Set<string>()
  for (const r of requests) {
    const since = held.back.get(r.key)
    const left = since === undefined ? 0 : TEAM_SCENE_BUBBLE_BACK_MS - (now - since)
    if (r.yields && left > 0) {
      kept.add(r.key)
      rechecks.push(left)
    }
  }
  // Why firm is enough: bubbles are placed in order, and the canvas asks for the lead's last.
  const laidOut = requests.map((r) => (kept.has(r.key) ? { ...r, yields: false } : r))
  const all = layoutTeamSceneBubbles(laidOut, scene, opts)
  const off = new Map<string, number | null>()
  for (const r of laidOut) {
    if (!r.yields) {
      continue
    }
    if (!all.some((box) => box.key === r.key)) {
      // Why only a spot given to another bubble: one kept out by a tag or the stage shows once it fits (ORCA-1509).
      if (layoutTeamSceneBubbles([r], scene, opts).length > 0) {
        off.set(r.key, null)
      }
      continue
    }
    if (!held.off.has(r.key)) {
      continue
    }
    const since = held.off.get(r.key) ?? now
    const left = TEAM_SCENE_BUBBLE_HOLD_MS - (now - since)
    if (left > 0) {
      off.set(r.key, since)
      rechecks.push(left)
    }
  }
  const boxes =
    off.size === 0
      ? all
      : layoutTeamSceneBubbles(
          laidOut.filter((r) => !off.has(r.key)),
          scene,
          opts
        )
  const back = new Map<string, number>()
  for (const box of boxes) {
    const since = kept.has(box.key) ? held.back.get(box.key) : undefined
    if (since !== undefined) {
      back.set(box.key, since)
    } else if (held.off.has(box.key)) {
      back.set(box.key, now)
      // Why a recheck: when its stay ends with no other change, it must yield to whoever needs its spot.
      rechecks.push(TEAM_SCENE_BUBBLE_BACK_MS)
    }
  }
  return {
    boxes,
    held: { off, back },
    recheckIn: rechecks.length > 0 ? Math.min(...rechecks) : null
  }
}

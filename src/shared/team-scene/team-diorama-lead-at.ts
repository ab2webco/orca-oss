import type { DioramaPoint } from './team-diorama-layout'
import type { DioramaLeadRound, DioramaLeadStep } from './team-diorama-lead-round'
import { polyAt } from './team-diorama-nav'

// Why apart from the plan: the plan lays the trip out once per read; these read it every frame.

/** The step the trip is on at `t`: where the lead stood before it, then each step, then its last hold. */
export function dioramaLeadStepAt(round: DioramaLeadRound, t: number): DioramaLeadStep {
  const live = round.steps.filter((s) => s.dur > 0)
  return live.find((s) => t >= s.start && t < s.start + s.dur) ?? live.at(-1)!
}

const easeInOut = (x: number): number => {
  const k = Math.min(1, Math.max(0, x))
  return k * k * (3 - 2 * k)
}

/**
 * Where the lead is at `t`, its heading and pose; `blink` shrinks it while the mage sends it.
 * `aboard` is how far it has stepped down from the dock onto its boat's deck, and `seat` how far it
 * has sat down there: both 0 on the ground, both 1 as it rows.
 */
export function dioramaLeadAt(
  round: DioramaLeadRound,
  t: number
): {
  at: DioramaPoint
  heading: DioramaPoint | null
  pose: 'walk' | 'sit' | 'talk' | 'idle'
  blink: number
  column: number | null
  aboard: number
  seat: number
} {
  const s = dioramaLeadStepAt(round, t)
  const k = Math.min(1, Math.max(0, (t - s.start) / s.dur))
  if (s.kind === 'walk' || s.kind === 'row') {
    const p = polyAt(s.pts, s.cum, easeInOut(k) * s.cum.at(-1)!)
    return {
      at: p.at,
      heading: p.heading,
      pose: s.kind === 'row' ? 'sit' : 'walk',
      blink: 1,
      column: s.kind === 'row' ? s.column : null,
      aboard: s.kind === 'row' ? 1 : 0,
      seat: s.kind === 'row' ? 1 : 0
    }
  }
  if (s.kind === 'board') {
    const e = easeInOut(k)
    const done = s.into ? e : 1 - e
    return {
      at: [s.from[0] + (s.to[0] - s.from[0]) * e, s.from[1] + (s.to[1] - s.from[1]) * e],
      heading: s.sitting ? null : [s.to[0] - s.from[0], s.to[1] - s.from[1]],
      pose: s.sitting ? 'sit' : 'walk',
      blink: 1,
      column: null,
      aboard: s.sitting ? 1 : done,
      seat: s.sitting ? done : 0
    }
  }
  if (s.kind === 'jump') {
    return {
      at: k < 0.5 ? s.from : s.to,
      heading: null,
      pose: 'idle',
      blink: Math.max(0.02, Math.abs(1 - 2 * k)),
      column: null,
      aboard: 0,
      seat: 0
    }
  }
  return {
    at: s.at,
    heading: s.face ? [s.face[0] - s.at[0], s.face[1] - s.at[1]] : null,
    pose: s.pose,
    blink: 1,
    column: null,
    aboard: 0,
    seat: 0
  }
}

/** Where a column's boat is at `t`: moored where its last trip in the round left it. */
export function dioramaBoatAt(
  round: DioramaLeadRound,
  column: number,
  home: DioramaPoint,
  t: number
): { at: DioramaPoint; heading: DioramaPoint | null; moving: boolean } {
  const tt = t
  let out: { at: DioramaPoint; heading: DioramaPoint | null; moving: boolean } = {
    at: home,
    heading: null,
    moving: false
  }
  for (const s of round.steps) {
    if (s.kind !== 'row' || s.column !== column || s.start > tt) {
      continue
    }
    if (tt < s.start + s.dur) {
      const p = polyAt(s.pts, s.cum, easeInOut((tt - s.start) / s.dur) * s.cum.at(-1)!)
      return { at: p.at, heading: p.heading, moving: true }
    }
    const n = s.pts.length
    out = {
      at: s.pts[n - 1]!,
      heading:
        n > 1 ? [s.pts[n - 1]![0] - s.pts[n - 2]![0], s.pts[n - 1]![1] - s.pts[n - 2]![1]] : null,
      moving: false
    }
  }
  return out
}

/** The jump the court mage is sending the lead on at `t`, and how far along it is; else null. */
export function dioramaLeadJumpAt(
  round: DioramaLeadRound,
  t: number
): { from: DioramaPoint; to: DioramaPoint; k: number } | null {
  const s = dioramaLeadStepAt(round, t)
  if (s.kind !== 'jump' || s.dur <= 0) {
    return null
  }
  return { from: s.from, to: s.to, k: Math.min(1, Math.max(0, (t - s.start) / s.dur)) }
}

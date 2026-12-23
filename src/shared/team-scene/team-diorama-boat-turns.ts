import type { DioramaLayout } from './team-diorama-layout'
import type { DioramaLeadRound } from './team-diorama-lead-round'

// Why turns: each column has one boat, moored at its home dock; the lead and the steward both row
// it, so while one has it away the other waits on its side (owner's Figures clip, ORCA-1692).

/** A column's boat away from its home dock: from stepping into it there until stepping out again. */
export type DioramaBoatAway = { column: number; start: number; end: number }

/** Both lists of boats away, each boat once. */
export const dioramaBoatsJoined = (
  a: readonly DioramaBoatAway[],
  b: readonly DioramaBoatAway[]
): DioramaBoatAway[] => [
  ...a,
  ...b.filter((x) => !a.some((y) => y.column === x.column && y.start === x.start))
]

const near = (a: readonly number[], b: readonly number[]) =>
  Math.abs(a[0]! - b[0]!) < 1e-6 && Math.abs(a[1]! - b[1]!) < 1e-6

/** When `round` has each column's boat away from home; one never brought back stays away for good. */
export function dioramaBoatAwayOf(
  round: DioramaLeadRound,
  layout: DioramaLayout
): DioramaBoatAway[] {
  const out: DioramaBoatAway[] = []
  const since = new Map<number, number>()
  const steps = round.steps
  steps.forEach((s, i) => {
    const home = s.kind === 'row' ? layout.homeDocks[s.column]?.boat : undefined
    if (s.kind !== 'row' || !home) {
      return
    }
    if (!since.has(s.column) && !near(s.pts[0]!, home)) {
      since.set(s.column, s.start)
    } else if (!since.has(s.column)) {
      let j = i
      while (steps[j - 1]?.kind === 'board') {
        j--
      }
      since.set(s.column, steps[j]!.start)
    }
    if (near(s.pts.at(-1)!, home) && s.dur > 0) {
      let j = i
      while (steps[j + 1]?.kind === 'board') {
        j++
      }
      out.push({
        column: s.column,
        start: since.get(s.column)!,
        end: steps[j]!.start + steps[j]!.dur
      })
      since.delete(s.column)
    }
  })
  for (const [column, start] of since) {
    out.push({ column, start, end: Infinity })
  }
  return out
}

/** The first time from `t` that a use of `column`'s boat lasting `dur` overlaps none of `away`. */
export function dioramaBoatFreeAt(
  away: readonly DioramaBoatAway[],
  column: number,
  t: number,
  dur: number
): number {
  const mine = away.filter((a) => a.column === column)
  for (let moved = true; moved && t < Infinity; ) {
    moved = false
    for (const a of mine) {
      if (t < a.end && a.start < t + dur) {
        t = a.end
        moved = true
      }
    }
  }
  return t
}

/**
 * Every row of the lead's and the steward's in time order: each boat is drawn where whoever rowed
 * it last left it. Why the lead's mooring mark moved: its round starts where its last trip left the
 * boat, marked as moored there from long ago, which put it before the steward's earlier rows and so
 * sent the boat home under the lead's feet; it counts from after them (ORCA-1692).
 */
export function dioramaBoatRowsOf(
  lead: DioramaLeadRound,
  others: readonly DioramaLeadRound[]
): DioramaLeadRound {
  const rows = (r: DioramaLeadRound) => r.steps.filter((s) => s.kind === 'row')
  const theirs = others.flatMap(rows)
  const from = lead.steps.find((s) => s.dur > 0 && s.start > -1e5)?.start ?? Infinity
  const mine = rows(lead).map((s) => {
    if (s.dur > 0 || s.start > -1e5) {
      return s
    }
    const before = theirs.filter((o) => o.kind === 'row' && o.column === s.column && o.start < from)
    return { ...s, start: Math.max(s.start, ...before.map((o) => o.start + o.dur)) }
  })
  return { steps: [...mine, ...theirs].sort((a, b) => a.start - b.start), total: Infinity }
}

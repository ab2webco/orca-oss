import { STEWARD_EFFORTS, modelRankOf } from './steward-rules'
import type { StewardDecision } from './steward-record'

// The steward's last move as a mark on the band (ORCA-1692). Mirrors Orca's
// src/shared/team-steward-recent.ts, which the mod cannot import: the arrow, the five minutes and
// the effort-only form for a move that left the model alone.

const RECENT_MS = 5 * 60_000
const ARROW = { raise: '↑', lower: '↓' } as const

const effortRank = (effort: string | null): number =>
  STEWARD_EFFORTS.indexOf(effort as (typeof STEWARD_EFFORTS)[number])

const familyOf = (model: string): string => {
  const family = /(haiku|sonnet|opus|fable)/i.exec(model)?.[1]?.toLowerCase()
  return family ? family[0]!.toUpperCase() + family.slice(1) : model
}

/** `↑ high · steward 08:20` for five minutes after an applied move that changed the pick; else null. */
export function stewardMarkOf(
  decisions: readonly StewardDecision[],
  now: number,
  timezone: string
): string | null {
  const move = decisions.findLast(
    (d) =>
      d.applied &&
      d.moment !== 'stand-down' &&
      (d.from.model !== d.to.model || d.from.effort !== d.to.effort)
  )
  if (!move || now < move.at || now - move.at >= RECENT_MS) {
    return null
  }
  const by =
    modelRankOf(move.to.model) - modelRankOf(move.from.model) ||
    effortRank(move.to.effort) - effortRank(move.from.effort)
  if (by === 0) {
    return null
  }
  const shown =
    move.from.model === move.to.model
      ? (move.to.effort ?? '')
      : [familyOf(move.to.model), move.to.effort].filter(Boolean).join(' · ')
  const clock = new Intl.DateTimeFormat('en-GB', {
    hour: '2-digit',
    minute: '2-digit',
    timeZone: timezone
  }).format(new Date(move.at))
  return `${ARROW[by > 0 ? 'raise' : 'lower']} ${shown} · steward ${clock}`
}

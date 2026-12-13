import { TEAM_STEWARD_ARROW, type TeamStewardLift } from './team-steward-sign'

// The steward's last move as a compact mark on surfaces with little room (ORCA-1692): the Team
// rows and the phone card. The mod's band mirrors it in hooks/steward-mark.ts, which cannot import.

/** How long after a move a row still shows it; later the row shows just the model. */
export const TEAM_STEWARD_RECENT_MS = 5 * 60_000

export type TeamStewardMove = { at: number; lift: TeamStewardLift; from: string; to: string }

const modelOf = (pick: string): string => pick.split(' · ')[0] ?? pick

/** `↑ high` when only the effort moved, `↓ Haiku 5.5 · low` when the model did. */
export function teamStewardCompactOf(move: TeamStewardMove): string {
  const sameModel = modelOf(move.from) === modelOf(move.to)
  const shown = sameModel ? (move.to.split(' · ')[1] ?? move.to) : move.to
  return `${TEAM_STEWARD_ARROW[move.lift]} ${shown}`
}

/** The compact mark while the move is recent, else null. */
export const teamStewardRecentOf = (
  move: TeamStewardMove | undefined,
  now: number
): string | null =>
  move && now >= move.at && now - move.at < TEAM_STEWARD_RECENT_MS
    ? teamStewardCompactOf(move)
    : null

/** The last move that changed the pick, from a card's steps (oldest first). */
export function teamStewardLastMoveOf(
  steps: readonly {
    at: number
    from: string
    to: string
    applied: boolean
    lift: 'raise' | 'lower' | 'same'
  }[]
): TeamStewardMove | undefined {
  const step = steps.findLast((one) => one.applied && one.lift !== 'same')
  return step && step.lift !== 'same'
    ? { at: step.at, lift: step.lift, from: step.from, to: step.to }
    : undefined
}

/** `↓ Haiku 5.5 · low`: the arrow and the whole pick, for a card that shows it in place of the model. */
export const teamStewardSignedOf = (
  move: TeamStewardMove | undefined,
  now: number
): string | null =>
  move && teamStewardRecentOf(move, now) ? `${TEAM_STEWARD_ARROW[move.lift]} ${move.to}` : null

export type TeamStewardStatusMark = { lift: TeamStewardLift; shown: string; clock: string }

/**
 * The status line's mark, `St↑ high 08:20` (St for the steward, so its arrow never reads as context's trend), and the columns it spends. The Windows line is ASCII
 * (`St+ high 08:20`): cmd would print the arrow and the pick's dot as mojibake. The full wording
 * stays in the Team card, since a status line has no columns to spare.
 */
export function teamStewardStatusMarkText(
  mark: TeamStewardStatusMark,
  ascii: boolean
): { text: string; columns: number } {
  const arrow = ascii ? (mark.lift === 'raise' ? '+' : '-') : TEAM_STEWARD_ARROW[mark.lift]
  // Why the pick's own dot too: `Haiku 5.5 · low` has one, and cmd would print it as mojibake.
  const shown = ascii ? mark.shown.replace(' \u00b7 ', ', ') : mark.shown
  const text = `St${arrow} ${shown} ${mark.clock}`
  return { text, columns: [...text].length }
}

/** The status line's mark for a card's steps while the last move is recent, else null. */
export function teamStewardStatusMarkOf(
  steps: Parameters<typeof teamStewardLastMoveOf>[0],
  now: number,
  clockOf: (at: number) => string
): TeamStewardStatusMark | null {
  const move = teamStewardLastMoveOf(steps)
  if (!move || teamStewardRecentOf(move, now) === null) {
    return null
  }
  const shown = teamStewardCompactOf(move).slice(2)
  return { lift: move.lift, shown, clock: clockOf(move.at) }
}

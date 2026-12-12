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

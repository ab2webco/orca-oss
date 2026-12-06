/** The member key of a ticket's independent reviewer, so it runs beside the ticket's author (ORCA-1516). */

/** Which reviewer a key names: the default one, or the second-provider Codex one (ORCA-1600). */
export type GameReviewerKind = 'review' | 'codex'

const SUFFIXES: Record<GameReviewerKind, string> = { review: '-REVIEW', codex: '-CODEX' }

/** `ORCA-12` → `ORCA-12-REVIEW` (or `ORCA-12-CODEX`): its own record, name and worktree, never the author's. */
export const gameReviewerKeyOf = (ticket: string, kind: GameReviewerKind = 'review'): string =>
  `${ticket.toUpperCase()}${SUFFIXES[kind]}`

/** The reviewed ticket of a reviewer key of either kind, or null for any other member key. */
export function reviewedTicketOf(key: string | null | undefined): string | null {
  const upper = key?.toUpperCase() ?? ''
  const suffix = Object.values(SUFFIXES).find(
    (one) => upper.endsWith(one) && upper.length > one.length
  )
  return suffix ? upper.slice(0, -suffix.length) : null
}

/** The reviewer key `game review` writes that a worktree name or branch is exactly (`bo/cin-12-review`), or null. */
export function gameReviewerKeyInTextOf(
  text: string | null | undefined,
  ticket: string
): string | null {
  const leaf = text?.toLowerCase().split('/').pop() ?? ''
  const kind = (Object.keys(SUFFIXES) as GameReviewerKind[]).find(
    (one) => leaf === gameReviewerKeyOf(ticket, one).toLowerCase()
  )
  return kind ? gameReviewerKeyOf(ticket, kind) : null
}

/** Whether a worktree name or branch is exactly a reviewer key `game review` writes. */
export const namesGameReviewerOf = (text: string | null | undefined, ticket: string): boolean =>
  gameReviewerKeyInTextOf(text, ticket) !== null

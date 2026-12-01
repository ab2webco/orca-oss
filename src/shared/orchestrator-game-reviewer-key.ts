/** The member key of a ticket's independent reviewer, so it runs beside the ticket's author (ORCA-1516). */

const SUFFIX = '-REVIEW'

/** `ORCA-12` → `ORCA-12-REVIEW`: its own record, name and worktree, never the author's. */
export const gameReviewerKeyOf = (ticket: string): string => `${ticket.toUpperCase()}${SUFFIX}`

/** The reviewed ticket of a reviewer key, or null for any other member key. */
export function reviewedTicketOf(key: string | null | undefined): string | null {
  const upper = key?.toUpperCase() ?? ''
  return upper.endsWith(SUFFIX) && upper.length > SUFFIX.length
    ? upper.slice(0, -SUFFIX.length)
    : null
}

/** Whether a worktree name or branch is exactly the reviewer key `game review` writes (`bo/cin-12-review`). */
export function namesGameReviewerOf(text: string | null | undefined, ticket: string): boolean {
  const leaf = text?.toLowerCase().split('/').pop() ?? ''
  return leaf === gameReviewerKeyOf(ticket).toLowerCase()
}

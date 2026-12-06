import { RuntimeClientError } from '../runtime-client'

/** What a ticket's independent reviewer starts with besides a member's launch (ORCA-1516). */
export type GameReviewLaunch = {
  ticket: string
  brief: string
  /** What the member's title calls it after the ticket; `review` when absent. */
  label?: string
  /** The author's branch on origin, which the reviewer's new worktree starts from. */
  baseBranch?: string
  /** The author's account, which the reviewer never runs on. */
  authorAccount?: { id: string; email: string }
}

/** Refuses a reviewer picked onto its author's account; `auto` already excludes it, a named one may not. */
export function refuseAuthorAccount(
  review: GameReviewLaunch | undefined,
  picked: { email: string } | null
): void {
  const author = review?.authorAccount
  if (review && author && picked?.email.toLowerCase() === author.email.toLowerCase()) {
    throw new RuntimeClientError(
      'invalid_argument',
      `${author.email} runs ${review.ticket}'s author; a reviewer needs another account. Name one with --account, or see \`orca game accounts\`.`
    )
  }
}

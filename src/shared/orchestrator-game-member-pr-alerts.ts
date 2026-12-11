import type { GameFleetRow } from './orchestrator-game-fleet-verbs'
import type { GameLeadAlertInput } from './orchestrator-game-lead-alerts'

/** What the lead watch's member alerts read about a member's PR: red CI, or none for an idle one. */

// Why (ORCA-1431): GitHub reads these only once every required check passed; the rollup also counts optional ones.
const REQUIRED_CHECKS_PASSED: ReadonlySet<string> = new Set(['clean', 'unstable'])

/** The red-CI line, naming GitHub's merge state; null when a required check cannot be what is red. */
export function ciRedLineOf(row: GameFleetRow, queued: ReadonlySet<string>): string | null {
  if (row.ci !== 'failure' || row.phase === 'finished') {
    return null
  }
  // Why: the queue admits a PR only with its required checks green, and its own alerts cover the run.
  if (
    (row.reviewUrl && queued.has(row.reviewUrl)) ||
    REQUIRED_CHECKS_PASSED.has(row.mergeState ?? '')
  ) {
    return null
  }
  return `CI red on ${row.review ?? 'no PR'}, merge state ${row.mergeState ?? 'unread'}: give it its next step now.`
}

// Why (ORCA-1431): a member's own review read misses a PR its branch does not head, or fails and reads as none.
export function hasPrNamingTicket(state: GameLeadAlertInput, ticket: string | null): boolean {
  if (!ticket) {
    return false
  }
  const named = new RegExp(`(?:^|[^A-Z0-9])${ticket.replace(/[^A-Z0-9_-]/gi, '')}(?![A-Z0-9])`, 'i')
  const queued = state.project?.queue?.entries ?? []
  const open = state.project?.reviews?.items ?? []
  return [...queued, ...open].some((one) => named.test(one.title))
}

// Why (ORCA-1700): the member's own read keeps a fresh branch's "no PR" for 15 min after its PR opens.
export function hasPrOnBranch(state: GameLeadAlertInput, branch: string | null): boolean {
  const name = branch?.replace(/^refs\/heads\//, '')
  return !!name && (state.project?.reviews?.heads ?? []).includes(name)
}

// Why (ORCA-1700): the member's review read is cached apart from the PR list; after a push it still names the old head.
export function isStaleHead(
  state: GameLeadAlertInput,
  review: { url: string; headSha?: string } | null | undefined
): boolean {
  const current = review ? state.project?.reviews?.headShas?.[review.url] : undefined
  return !!review?.headSha && !!current && current !== review.headSha
}

/** What the idle-with-no-PR line read, so the lead can tell a missing PR from a missed one. */
export function noPrEvidenceOf(state: GameLeadAlertInput, row: GameFleetRow): string {
  const branch = row.branch ? `none for ${row.branch}` : 'no branch read'
  const lists = [
    state.project?.reviews ? 'open PRs' : null,
    state.project?.queue?.entries ? 'merge queue' : null
  ].filter((one) => one !== null)
  const named =
    row.ticket && lists.length > 0 ? `, none naming ${row.ticket} in ${lists.join(' or ')}` : ''
  return `${branch}${named}`
}

// Why (ORCA-1700): a project may move a merged ticket to a deploy or QA state first; freeing the member then drops that step.
export function mergedLineOf(
  review: string,
  status: string | null,
  group: string | undefined,
  next: string
): string {
  if (group === 'review') {
    return `PR ${review}: ticket is ${status}, a step after the merge. Keep the member until it is done, then remove its worktree and branch and free it (${next}).`
  }
  const ticket = group === 'done' ? 'ticket already done' : 'ticket to done with a comment'
  return `PR ${review}: ${ticket}, remove its worktree and branch, free it (${next}).`
}

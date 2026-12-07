import type { GameReview } from './orchestrator-game-state'

/** What the built-in review brief names: the PR at its head and the ticket, never the lead's view (ORCA-1516). */
export type GameReviewBriefInput = {
  ticket: string
  ticketUrl?: string
  review: Pick<GameReview, 'provider' | 'number' | 'url'> & { headSha: string }
  /** The author's branch, which the reviewer's worktree starts from; absent when Orca cannot tell. */
  branch?: string
  /** A second reviewer from another provider (ORCA-1600): the risky areas the PR touches, none with --any-pr. */
  second?: { provider: string; areas: readonly string[]; single?: true }
}

function secondLinesOf(second: GameReviewBriefInput['second']): string[] {
  if (!second) {
    return []
  }
  const areas =
    second.areas.length > 0 ? ` It touches ${second.areas.join(', ')}: look hardest there.` : ''
  return [
    second.single
      ? `- No second provider had a usable account, so you review on the author's own provider as a blind judge: work from the diff alone, never from the author's reasoning, so you catch what its own checks missed.${areas}`
      : `- You are its second reviewer, on ${second.provider}, so you catch what one model checking twice would miss.${areas}`,
    '- Number each finding F1, F2, … in your report, most severe first: the lead accepts, rejects or defers each by its number on the ticket.'
  ]
}

// Why per provider: the head of a PR from a fork is only reachable through the host's own ref.
const HOST_COMMANDS: Partial<Record<GameReview['provider'], (n: number) => [string, string]>> = {
  github: (n) => [`pull/${n}/head`, `gh pr diff ${n}`],
  gitlab: (n) => [`merge-requests/${n}/head`, `glab mr diff ${n}`]
}

/** The ref that fetches a PR's head from origin: the host's own PR ref, else the author's branch. */
export const gameReviewHeadRefOf = (
  review: Pick<GameReview, 'provider' | 'number'>,
  branch?: string
): string | undefined => HOST_COMMANDS[review.provider]?.(review.number)[0] ?? branch

function checkoutLineOf(input: GameReviewBriefInput): string {
  const { review } = input
  const ref = gameReviewHeadRefOf(review, input.branch)
  const fetch = ref ? `git fetch origin ${ref} && ` : ''
  return `First pin the head: run \`${fetch}git checkout --detach ${review.headSha}\` and review exactly that commit. If the PR moved past it while you work, finish on ${review.headSha} and say so.`
}

/** The task a reviewer gets: who it is, what to read, how to judge, and the verdict it reports. */
export function renderGameReviewBrief(input: GameReviewBriefInput): string {
  const { review, ticket } = input
  const diff = HOST_COMMANDS[review.provider]?.(review.number)[1] ?? `the diff of ${review.url}`
  const verdict = {
    url: review.url,
    headSha: review.headSha,
    verdict: 'findings | clean',
    counts: { actOn: 0, consider: 0, noted: 0, dismissed: 0 }
  }
  return [
    `Review ${ticket}'s PR as its independent reviewer. You are not its author: you report findings, you change nothing of theirs.`,
    `PR: ${review.url} (#${review.number}) at head ${review.headSha}.`,
    checkoutLineOf(input),
    `Ticket: ${ticket}${input.ticketUrl ? ` ${input.ticketUrl}` : ''}. Read its acceptance and every comment (\`orca plane issue ${ticket} --comments\`, or the project's tracker) before the diff, and judge the code against that acceptance, not against the PR text. You get no notes from the lead or the author on purpose.`,
    '',
    'Rules:',
    `- Never commit to, push to or force-push the author's branch, never comment on or approve the PR as anyone, and never merge or enqueue it. Your worktree and branch stay local.`,
    `- Read the whole diff (\`${diff}\`) and the code around each hunk; trace callers before you claim something is reachable.`,
    '- Run each new or changed test against the old code too (revert the non-test change locally): a test that passes on the old code proves nothing. Say which ones fail there.',
    '- Each finding has file:line, a concrete failing scenario (input or state → wrong result) and a severity: a bug the PR adds, a bug that was already there, or a nit. Rank them most severe first.',
    '- Sort every finding into act-on, consider, noted or dismissed, with a one-line reason. A finding two independent reviewers raise is high signal; a lone one is lower.',
    '- For each bot or tool comment on the PR, say whether to fix it, dismiss it (with a concrete reason) or ask about it.',
    ...secondLinesOf(input.second),
    '- Write the whole review to a file and give its path as reportPath.',
    '',
    `Report once with worker_done (status success only when the review is finished). Its envelope carries a review field: verdict findings when any finding is act-on, else clean, and the count in each group:`,
    JSON.stringify(verdict)
  ].join('\n')
}

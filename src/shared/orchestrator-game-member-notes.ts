// Why: members' own gh CI loops spent the GitHub budget the lead needs to merge (ORCA-877).
export const GAME_MEMBER_CI_NOTE =
  "CI: read your PR's checks from Orca with `orca game state --json` (`.review.ci` is pending, success or failure, and `.review.ciWaiting` names any workflow that has not finished; `.review.mergeState` is GitHub's merge state, and only `clean` can merge); it shares one cached GitHub read with your lead. Do not poll `gh pr checks` or `gh run view`: they spend the GitHub budget the whole team shares."

// Why: from the 2026-11-14 lead audits (ORCA-1214); project rules and the lead still come first.
export const GAME_MEMBER_REPORT_RULES = [
  'Before your first commit, estimate the diff: when it will pass about 400 lines outside tests, send your lead a split plan (one PR per part, in order) before you commit.',
  "Send worker_done once, with `--dispatch-capability`, after your last PR; on a ticket with several PRs, report each earlier one with the `merge_ready` command in your brief, which keeps you working. If Orca refuses it for anything but the envelope field errors it lists, send the same text to your lead with `orca orchestration send --to <lead handle> --dispatch-capability <yours> --type escalation --subject report` (a paired-host member's lead handle is `Run home`); never resend worker_done.",
  'When CI is red and the cause is outside your change, still name the failing job, its run id and the cause, propose who fixes it, and tell your lead. Never go idle on a red PR.',
  "When your lead relays the person's answer, check its `oq_` id with `orca game owner-question <id>` before a hard-to-undo step (merge, deploy, release). Ask the person again only when that record is missing, not answered, or does not cover the step."
].join('\n')

export const withGameMemberNotes = (
  spec: string,
  playbookLine: string | null = null,
  projectRules?: string
): string =>
  `${spec}\n\n${playbookLine ? `${playbookLine}\n\n` : ''}${GAME_MEMBER_CI_NOTE}\n\n${GAME_MEMBER_REPORT_RULES}${projectRules ? `\n\nProject rules:\n${projectRules}` : ''}`

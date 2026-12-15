// Why: members' own gh CI loops spent the GitHub budget the lead needs to merge (ORCA-877).
export const GAME_MEMBER_CI_NOTE =
  "CI: read your PR's checks from Orca with `orca game state --json` (`.review.ci` is pending, success or failure, and `.review.ciWaiting` names any workflow that has not finished; `.review.mergeState` is GitHub's merge state, and only `clean` can merge); it shares one cached GitHub read with your lead. Do not poll `gh pr checks` or `gh run view`: they spend the GitHub budget the whole team shares."

// Why: from the 2026-11-14 lead audits (ORCA-1214); project rules and the lead still come first.
export const GAME_MEMBER_REPORT_RULES = [
  'One topic per PR, opened from main and never stacked on another open PR; a PR has no size limit.',
  "Send worker_done once, with `--dispatch-capability`, after your last PR; on a ticket with several PRs, report each earlier one with the `merge_ready` command in your brief, which keeps you working. If Orca refuses it for anything but the envelope field errors it lists, send the same text to your lead with `orca orchestration send --to <lead handle> --dispatch-capability <yours> --type escalation --subject report` (a paired-host member's lead handle is `Run home`); never resend worker_done.",
  'When CI is red and the cause is outside your change, still name the failing job, its run id and the cause, propose who fixes it, and tell your lead. Never go idle on a red PR.',
  // Why: members spent 3.6 turns each re-running a sleep or status read in Nov-Dec 2026 (ORCA-1661).
  'Wait by blocking on one command or by ending your turn, never by polling turn after turn. For CI, start one shell loop that reads `orca game state --json` about once a minute and exits when `.review.ci` is no longer pending (in the background when your tool wakes you on its exit, then end your turn); for an answer from your lead, `orca orchestration ask` already blocks. A turn spent on a lone `sleep`, or on the same status read or `orca orchestration check` as the turn before, is a poll turn.',
  "When your lead relays the person's answer, check its `oq_` id with `orca game owner-question <id>` before a hard-to-undo step (merge, deploy, release). Ask the person again only when that record is missing, not answered, or does not cover the step.",
  // Why: the Team thread is a group chat; a copy to the named member keeps the lead the coordinator (ORCA-1754).
  'To ask another member something, write to your lead as usual and name them with `@name` or `@ticket`: Orca passes a copy to them and the person sees it in the Team thread. Never answer a thank-you or an acknowledgement; Orca passes none of them on.'
].join('\n')

export const withGameMemberNotes = (
  spec: string,
  playbookLine: string | null = null,
  projectRules?: string
): string =>
  `${spec}\n\n${playbookLine ? `${playbookLine}\n\n` : ''}${GAME_MEMBER_CI_NOTE}\n\n${GAME_MEMBER_REPORT_RULES}${projectRules ? `\n\nProject rules:\n${projectRules}` : ''}`

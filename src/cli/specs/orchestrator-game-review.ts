import type { CommandSpec } from '../args'
import { GLOBAL_FLAGS } from '../args'

/** An independent reviewer for a member's PR, which is never its author (ORCA-1516). */
export const ORCHESTRATOR_GAME_REVIEW_COMMAND_SPECS: CommandSpec[] = [
  {
    path: ['game', 'review'],
    summary: "Start an independent reviewer for a member's open PR, which is never its author",
    usage:
      'orca game review <ticket|PR number|PR url> [--on <host> [--repo <selector>]] [--account <email|id>] [--agent <id>] [--model <id>] [--effort <level>] [--permission no-push|default] [--past-busy <why>] [--past-start-block <why>] [--codex [--any-pr]] [--json]',
    allowedFlags: [
      ...GLOBAL_FLAGS,
      'target',
      'on',
      'repo',
      'account',
      'agent',
      'model',
      'effort',
      'permission',
      'past-busy',
      'past-start-block',
      'codex',
      'any-pr'
    ],
    positionalArgs: ['target'],
    notes: [
      "Run it from the lead terminal. The reviewer is its own member, <TICKET>-REVIEW, in a new worktree from the author's pushed branch: it starts beside the live author, needs no --past-pr-cap (it opens no PR) and never pushes to the author's branch.",
      'It prefers a paired host with room that is not the author\'s and takes a reviewer\'s verdict (--on <host> names one), else this Orca, under game launch\'s member cap and load checks (--past-busy "<why>" passes the load check); it skips a paired host whose last member start stopped at agent startup, for 30 minutes or until a start there reaches ready, and --on that host needs --past-start-block "<why>"; the output says where and why. It runs on --account or the freest account that is not the author\'s.',
      'A Claude reviewer launches with --permission no-push: Claude denies it git push and PR merge, enqueue, approve and comment, even under --dangerously-skip-permissions, and keeps that on resume. It is a deny-list, not a sandbox. --permission default starts it as before; an Orca too old to apply it, here or on the paired host, refuses rather than start it able to push.',
      "Its built-in brief gives the PR head and the ticket's acceptance, none of the lead's conclusions, and asks for ranked findings and a verdict on worker_done's review field; the PR's gate reads running until it comes.",
      '--codex starts a second reviewer from another provider, <TICKET>-CODEX, beside the first: codex on a managed Codex account with quota, only on a paired host it picks, never this Orca (it refuses --on and --agent). It reviews a PR that touches accounts and credentials, orchestration and the lead, SSH, the remote wire, or release and CI (Orca reads its files with git against the merge base; --any-pr skips that check). Its brief names those areas and asks for findings numbered F1, F2, …; its verdict lands on the same head-bound gate.',
      'With no paired host with room and a Codex account with quota, --codex falls back to a blind same-provider <TICKET>-REVIEW with the same F-numbered findings and game triage, and notes on the ticket (Plane) that it ran single-provider; it refuses while <TICKET>-REVIEW is live.'
    ],
    examples: [
      'orca game review ORCA-1516',
      'orca game review https://github.com/o/r/pull/1563 --account ana@example.com',
      'orca game review ORCA-1600 --codex'
    ]
  },
  {
    path: ['game', 'red-check'],
    summary: "Show which of a PR's new tests CI saw fail on the merge base and pass on its head",
    usage: 'orca game red-check <ticket|PR number|PR url> [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'target'],
    positionalArgs: ['target'],
    notes: [
      "It reads the fix-pr-proof artifact of the PR head's 'fix PR proof' job, which ran the PR's added and changed vitest files on the merge base and on the head, so no test runs on any member's machine.",
      'The result stays on this Orca for that head: the PR shows review.redCheck in game state until a push. A PR with no new test red on the base is FLAGGED, and its ready line says so.',
      'A ticket or PR number names a member of this lead; any other GitHub PR is named by its URL.'
    ],
    examples: [
      'orca game red-check ORCA-1596',
      'orca game red-check https://github.com/o/r/pull/1713'
    ]
  },
  {
    path: ['game', 'triage'],
    summary: "Record the lead's accept, reject or defer on each finding of a PR's Codex review",
    usage: 'orca game triage <ticket|PR number|PR url> --file <triage.json> [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'target', 'file'],
    positionalArgs: ['target'],
    notes: [
      'The file holds {"headSha": "<sha>", "findings": [{"id": "F1", "decision": "accept|reject|defer", "reason": "…"}]}: one entry for every finding the Codex verdict counted, each with a reason. headSha is optional; when given it must be the PR\'s current head.',
      'The triage binds to the head the Codex verdict read: a later push needs a new game review --codex. With no finding accepted the Codex findings stop holding the PR at that head; an accepted one keeps it held until the author fixes it and pushes.',
      'It posts the decisions on the ticket, one finding per line (Plane; another tracker prints them to record by hand).'
    ],
    examples: ['orca game triage ORCA-1600 --file triage.json']
  }
]

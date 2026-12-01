import type { CommandSpec } from '../args'
import { GLOBAL_FLAGS } from '../args'

/** An independent reviewer for a member's PR, which is never its author (ORCA-1516). */
export const ORCHESTRATOR_GAME_REVIEW_COMMAND_SPECS: CommandSpec[] = [
  {
    path: ['game', 'review'],
    summary: "Start an independent reviewer for a member's open PR, which is never its author",
    usage:
      'orca game review <ticket|PR number|PR url> [--on <host> [--repo <selector>]] [--account <email|id>] [--agent <id>] [--model <id>] [--effort <level>] [--past-busy <why>] [--json]',
    allowedFlags: [
      ...GLOBAL_FLAGS,
      'target',
      'on',
      'repo',
      'account',
      'agent',
      'model',
      'effort',
      'past-busy'
    ],
    positionalArgs: ['target'],
    notes: [
      "Run it from the lead terminal. The reviewer is its own member, <TICKET>-REVIEW, in a new worktree from the author's pushed branch: it starts beside the live author, needs no --past-pr-cap (it opens no PR) and never pushes to the author's branch.",
      "It prefers a paired host with room that is not the author's and takes a reviewer's verdict (--on <host> names one), else this Orca, under game launch's member cap and load checks (--past-busy \"<why>\" passes the load check); the output says where and why. It runs on --account or the freest account that is not the author's.",
      "Its built-in brief gives the PR head and the ticket's acceptance, none of the lead's conclusions, and asks for ranked findings and a verdict on worker_done's review field; the PR's gate reads running until it comes."
    ],
    examples: [
      'orca game review ORCA-1516',
      'orca game review https://github.com/o/r/pull/1563 --account ana@example.com'
    ]
  }
]

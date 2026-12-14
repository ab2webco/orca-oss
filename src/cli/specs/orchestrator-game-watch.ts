import { GLOBAL_FLAGS, type CommandSpec } from '../args'

export const ORCHESTRATOR_GAME_WATCH_COMMAND_SPECS: CommandSpec[] = [
  {
    path: ['game', 'watch'],
    summary: "Print a line each time the lead's fleet changes, for the game band to refresh on",
    usage: 'orca game watch [--lead]',
    allowedFlags: [...GLOBAL_FLAGS, 'lead'],
    notes: [
      'Prints `ready <version>` once, then `fleet <version>` on each member launch, release, stop, state change, STOP switch or orchestration message. Runs until Orca closes.',
      'An Orca host without it fails with an unknown-method error; the band then refreshes on its poll alone.',
      "--lead prints `alert <line>` instead of fleet ticks, once per condition the lead must act on: a member gone from its host, limited, needing you, orphaned, idle with no PR open or queued for its ticket, on red CI the GitHub merge state does not clear, with a merged PR, paused, or with a launch queued 20+ min; mail waiting on the lead with no reply, or an owner answer not yet acked; a merge-queue entry failed, dropped, merged, past 3 h, or with a run that failed a job or stalled. It re-prints an alert that clears and comes back, except a CI-red, ready-to-merge or merged line while its PR stays at the head it was said for, and never a ready-to-merge line for a PR it saw queued at that head. A dequeue by the gh login Orca reads with and a member paused under the project's STOP are the lead's own and stay quiet; a merge the member's own line names is said once. A queue run alerts on a failed job, or on no job progress for 1 h (a host older than that sends no job times: then 1 h of checks). It reads the same cached state as the band, on each fleet change and at most once a minute otherwise, so it adds no GitHub polling.",
      "--lead also prints each member `game sweep` would free. It reconnects when Orca's runtime stops answering, prints one `alert watch lost` and one `alert watch reconnected` line, and ends only after 30 min down or on another failure, with an `alert watch stopped` line. The alerts it printed are kept on the host per lead pane, so a restarted watch repeats none.",
      "--lead also carries the lead's report wait: one compact `report` line per worker_done, merge_ready, escalation, question and decision_gate message: its type, ticket, PR and head, a worker_done's status and claims by level, the subject, a fenced excerpt of the body, and the `orchestration inbox --id` read that prints it whole. A question acked without a reply keeps a line with its reply command. It acks each delivery with its next wait, after the line is flushed, so the lead never acks by hand. While another report wait holds the lead's mail it prints one alert and takes over when that wait ends. Without an Orca terminal handle it says once that reports are not in the watch, and the alerts keep coming."
    ],
    examples: ['orca game watch', 'orca game watch --lead']
  },
  {
    path: ['game', 'settle'],
    summary:
      "Hold a ticket's or PR's lead-watch alerts on purpose, with a reason, until its state changes",
    usage: 'orca game settle <ticket|#pr> --reason <text> | <ticket|#pr> --clear | --list [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'subject', 'reason', 'clear', 'list'],
    positionalArgs: ['subject'],
    notes: [
      "For the lead's deliberate holds only: a PR held for captures, a member waiting on another PR, a branch with no PR by design. The watch already stays quiet for an unchanged state, the lead's own dequeues and STOP, and a queue run that is moving.",
      "The watch keeps every alert about that ticket or PR quiet while it stays as it was when settled: the PR's head and merge state, whether the ticket's member has a PR, and whether that member is still there and not limited, needing you or finished. Any change ends the hold and the alert prints again.",
      "Holds live on the host with the watch's cursor, per lead pane, so a restarted watch keeps them. --list prints the holds still in force; --clear ends one now."
    ],
    examples: [
      'orca game settle ORCA-1728 --reason "no PR by design until #1896 merges"',
      'orca game settle "#1907" --reason "held for captures"',
      'orca game settle --list'
    ]
  }
]

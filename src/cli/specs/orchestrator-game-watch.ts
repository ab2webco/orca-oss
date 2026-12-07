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
      '--lead prints `alert <line>` instead of fleet ticks, once per condition the lead must act on: a member gone from its host, limited, needing you, orphaned, idle with no PR open or queued for its ticket, on red CI the GitHub merge state does not clear, with a merged PR, paused, or with a launch queued 20+ min; mail waiting on the lead with no reply, or an owner answer not yet acked; a merge-queue entry failed, dropped, merged, past 3 h, or with a run past 1 h. It re-prints an alert that clears and comes back, but never a ready-to-merge line for a PR it saw queued at that head. It reads the same cached state as the band, on each fleet change and at most once a minute otherwise, so it adds no GitHub polling.',
      "--lead also prints each member `game sweep` would free. It reconnects when Orca's runtime stops answering, prints one `alert watch lost` and one `alert watch reconnected` line, and ends only after 30 min down or on another failure, with an `alert watch stopped` line. The alerts it printed are kept on the host per lead pane, so a restarted watch repeats none.",
      "--lead also carries the lead's report wait: one compact `report` line per worker_done, merge_ready, escalation, question and decision_gate message: its type, ticket, PR and head, a worker_done's status and claims by level, the subject, a fenced excerpt of the body, and the `orchestration inbox --id` read that prints it whole. A question acked without a reply keeps a line with its reply command. It acks each delivery with its next wait, after the line is flushed, so the lead never acks by hand. While another report wait holds the lead's mail it prints one alert and takes over when that wait ends. Without an Orca terminal handle it says once that reports are not in the watch, and the alerts keep coming."
    ],
    examples: ['orca game watch', 'orca game watch --lead']
  }
]

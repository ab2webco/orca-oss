import type { CommandSpec } from '../args'
import { GLOBAL_FLAGS } from '../args'

/** The project's shared board: its event record, the STOP switch and the inboxes. */
export const ORCHESTRATOR_GAME_BOARD_COMMAND_SPECS: CommandSpec[] = [
  {
    path: ['game', 'events'],
    summary:
      "The project's event record: claims, PRs, merges, QA handoffs, parked questions, failures, stop and resume",
    usage: 'orca game events [--ticket <id>] [--since <date>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'ticket', 'since'],
    notes: [
      'Kinds: claimed, pr_opened, merged, qa_handoff, question_parked, failed, stopped, resumed; newest first.',
      '`game launch` posts claimed, `game sweep` and `game fleet` post merged and qa_handoff once each, `game stop --hold` and `game resume` post stopped and resumed; members post their own with `orca game event`.',
      'Kept per project on the Orca host that runs the lead, next to `game history`, the last 500 events. Read-only.'
    ],
    examples: ['orca game events', 'orca game events --ticket CIN-12 --json']
  },
  {
    path: ['game', 'event'],
    summary: "Post one event to the project's event record",
    usage: 'orca game event <kind> [--text <text>] [--ticket <id>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'kind', 'text', 'ticket'],
    positionalArgs: ['kind'],
    notes: [
      'Kinds: claimed, pr_opened, merged, qa_handoff, question_parked, failed, stopped, resumed.',
      'A member posts under its own ticket, whatever --ticket says; the lead names the ticket with --ticket.',
      '--text is at most 600 characters.'
    ],
    examples: [
      'orca game event pr_opened --text "PR #41 open"',
      'orca game event question_parked --text "Which seat map?"'
    ]
  },
  {
    path: ['game', 'resume'],
    summary: "Clear the project's persistent STOP so launches, waves and pushes run again",
    usage: 'orca game resume [--json]',
    allowedFlags: [...GLOBAL_FLAGS],
    notes: [
      'Run it only when the person says to resume. It relaunches nothing: launch or wave again after it.',
      'Posts a resumed event. A member cannot clear STOP; only the lead can.',
      'If the STOP file cannot be removed, the result says STOP is still set.'
    ],
    examples: ['orca game resume']
  },
  {
    path: ['game', 'resume-members'],
    summary: 'Bring back the members Orca or the machine restart left paused, or free them',
    usage: 'orca game resume-members [<ticket>[,<ticket>...]] [--discard] [--dry-run] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'tickets', 'discard', 'dry-run'],
    positionalArgs: ['tickets'],
    notes: [
      "`game fleet` lists paused members: the lead's members that ran before Orca closed or the machine restarted and are not live now. Their tickets stay held, so launch and wave never start a second member for one.",
      'Each is resumed in turn, never past the cap: a Claude member reopens its own conversation in its worktree on its account; any other member, or one whose conversation cannot reopen, starts a new agent in its worktree. Either way a fresh dispatch on its own task reports to this lead.',
      'A member whose task finished (worker_done succeeded) or whose worktree is gone is reported and not started.',
      "The lead binds the run that owns the members' tasks first; it never takes over that run while it leads live members in another.",
      '--discard frees the named members, or all of them; on a damaged saved file, it sets the file aside, bytes kept, and starts a new record. A file from a newer Orca is left as it is. Worktrees are never touched.'
    ],
    examples: [
      'orca game resume-members --dry-run',
      'orca game resume-members',
      'orca game resume-members CIN-12 --discard'
    ]
  },
  {
    path: ['game', 'pr-cap-check'],
    summary: "Exits 3 when this member's gh pr create would pass its project's open-PR cap",
    usage: 'orca game pr-cap-check',
    allowedFlags: [...GLOBAL_FLAGS],
    notes: [
      "Orca's gh wrapper runs it before every gh pr create in an Orca terminal. The lead and plain sessions always pass.",
      "Exit 0 passes, 3 refuses, and any other code means not checked, so gh runs and the lead's watch alerts."
    ],
    examples: ['orca game pr-cap-check']
  },
  {
    path: ['game', 'arcade'],
    summary:
      "The lead's saved arcade plays: read, play or keep one, or pay the terminal's kept offers",
    usage: 'orca game arcade [play|keep|migrate] [--offers <id,...>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'action', 'offers'],
    positionalArgs: ['action'],
    notes: [
      "A member's perfect merge saves one play on the Orca host that runs the lead, at most 9. Only the lead reads or spends them.",
      "migrate pays each offer id the terminal's old 15-second countdown kept, once; the game mod sends them by itself."
    ],
    examples: ['orca game arcade', 'orca game arcade play --json']
  },
  {
    path: ['game', 'xp'],
    summary:
      "The lead's team XP and its newest rewards, or a report of rewards the game mod toasted",
    usage: 'orca game xp [--rewards <json>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'rewards'],
    notes: [
      "The total is the project's characters' XP plus every reward reported here, kept on the Orca host that runs the lead. The panel's level bar and the mod's score line both show it.",
      'A reward is counted once by its id, and one PR earns once whichever pane saw it; the game mod reports by itself.'
    ],
    examples: ['orca game xp', 'orca game xp --json']
  },
  {
    path: ['game', 'inbox'],
    summary: "Messages to the lead or to one ticket's member, kept after the member closed",
    usage:
      'orca game inbox [--ticket <id>] [--unread] [--mark-read] [--settle <msg> --note <why>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'ticket', 'unread', 'mark-read', 'settle', 'note'],
    notes: [
      "Reads Orca orchestration mail, which outlives a closed member and an app restart: the lead's terminal and run mailbox, or every terminal and dispatch the ticket's members had in the lead's current run. Newest first, the last 50.",
      'A member reads only its own ticket; the lead its own inbox, or a ticket with --ticket.',
      "A message is unread until the agent it was sent to read it (orchestration check) or --mark-read passed it. --mark-read moves the game's own read cursor and never marks orchestration mail read, so the lead's `orchestration check --wait` still gets it.",
      'A worker_done is shown once per dispatch, even when it was sent twice.',
      "--settle stops a message waiting on the lead without a reply, for mail no reply can settle (a legacy Run, a lead handle since reminted, a sender who is gone): it keeps --note in the lead's inbox as the audit and `game watch --lead` stops alerting on it. A member's question is answered, never settled.",
      '`game state` gives the lead each inbox with its unread count and last message (`inboxes`).'
    ],
    examples: [
      'orca game inbox --unread',
      'orca game inbox --ticket CIN-12 --json',
      'orca game inbox --mark-read',
      'orca game inbox --settle msg_620d927b806d --note "Recorded on ORCA-1431; legacy Run"'
    ]
  },
  {
    path: ['game', 'ask-owner'],
    summary: 'Ask the person a question as a record they can find and answer, not chat text',
    usage:
      'orca game ask-owner --question <text> [--ticket <id>]... [--option <text>]... [--context <link or line>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'question', 'ticket', 'option', 'context'],
    notes: [
      'Only the lead asks the person; a member asks its lead with `orchestration ask`. Kept on the Orca host that runs the lead, next to `game events`, until it is answered.',
      'Repeat --option for each choice, at most 6. --context is a link or one line that lets the person answer without your chat.',
      'Repeat --ticket (or give A,B) when one answer covers several tickets, at most 10: the member of each named ticket can read it with `game owner-question`, on any host, and the answer reaches you once.',
      "The person's answer reaches you once as an escalation from `owner`, which your mail watch already passes. Act on it, and record it on the ticket unless the project sets `orchestrator.recordAnswersOnTicket: false`."
    ],
    examples: [
      'orca game ask-owner --ticket ORCA-12 --question "Ship the arcade in lab.111?" --option Yes --option "Wait for lab.112" --context "PR #41"',
      'orca game ask-owner --ticket ORCA-12 --ticket ORCA-14 --question "Merge both PRs today?" --option Yes --option No'
    ]
  },
  {
    path: ['game', 'owner-questions'],
    summary: 'What the lead asked the person that still waits for an answer',
    usage: 'orca game owner-questions [--all] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'all'],
    notes: [
      'Open questions oldest first, with ticket, time asked, numbered options and context. --all adds the answered and withdrawn ones kept for the audit, the last 200.'
    ],
    examples: ['orca game owner-questions', 'orca game owner-questions --all --json']
  },
  {
    path: ['game', 'owner-question'],
    summary: "Read one question the lead asked the person and the person's answer, by its id",
    usage: 'orca game owner-question <id> [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'id'],
    positionalArgs: ['id'],
    notes: [
      'A member checks an owner answer its lead relays before a hard-to-undo step, instead of asking the person again. It reads only questions that name its ticket, including one asked for several tickets, from any host.',
      "On a paired host it reads what the lead's host shares on each change and every minute; when that copy is over 3 minutes old it says it cannot confirm, instead of 'not answered yet'.",
      'Shows when and where it was answered: the Inbox, a phone, or `game answer-owner` in a terminal.'
    ],
    examples: [
      'orca game owner-question oq_1a2b3c4d5e6f',
      'orca game owner-question oq_1a2b3c4d5e6f --json'
    ]
  },
  {
    path: ['game', 'answer-owner'],
    summary: 'Answer a question the lead asked the person; the lead is told',
    usage: 'orca game answer-owner <id> (--pick <n> | --answer <text>) [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'id', 'pick', 'answer'],
    positionalArgs: ['id'],
    notes: [
      "The person's answer: --pick takes an option by its number in `game owner-questions`, --answer is free text.",
      'The lead receives it once as an escalation. The same answer again is a no-op; a different one is refused. A member cannot answer.'
    ],
    examples: [
      'orca game answer-owner oq_1a2b3c4d5e6f --pick 2',
      'orca game answer-owner oq_1a2b3c4d5e6f --answer "Wait until Monday"'
    ]
  },
  {
    path: ['game', 'withdraw-owner'],
    summary: 'Withdraw a question the lead asked the person and no longer needs answered',
    usage: 'orca game withdraw-owner <id> [--reason <text>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'id', 'reason'],
    positionalArgs: ['id'],
    notes: [
      'Only the lead withdraws. It leaves the Inbox and the phone, and an answer to it is refused; a member reading it with `game owner-question` is told it will not be answered.',
      'Orca also closes an open question once the member of every ticket it names is freed after it was asked (`game stop`, sweep). One with no ticket waits for an answer or a withdraw.',
      'The same id again is a no-op; an answered question is refused, since its answer stands.'
    ],
    examples: [
      'orca game withdraw-owner oq_1a2b3c4d5e6f',
      'orca game withdraw-owner oq_1a2b3c4d5e6f --reason "Merged without it"'
    ]
  },
  {
    path: ['game', 'decision', 'add'],
    summary: "Record a project decision or a pending follow-up in the runtime's trail, not chat",
    usage:
      'orca game decision add (--decision <text> | --follow-up <text>) [--ticket <id>] [--why <text>] [--evidence <link or line>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'decision', 'follow-up', 'ticket', 'why', 'evidence'],
    notes: [
      'Only the lead records. Kept per project on the Orca host that runs the lead, next to `game events`, so the next lead (after --fresh or a compaction) reads it.',
      '--follow-up records something left for later: it stays pending in `game decision list` until `game decision done <id>`.'
    ],
    examples: [
      'orca game decision add --ticket ORCA-12 --decision "Split into 3 PRs" --why "~900 lines" --evidence "PR #41"',
      'orca game decision add --ticket ORCA-12 --follow-up "Drop the legacy flag after lab.130"'
    ]
  },
  {
    path: ['game', 'decision', 'list'],
    summary: "The project's pending follow-ups and its latest decisions, from any lead",
    usage: 'orca game decision list [--ticket <id>] [--all] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'ticket', 'all'],
    notes: [
      'Pending follow-ups oldest first, then decisions newest first: the last 20, or every one kept with --all (the last 500; a pending follow-up is never dropped).'
    ],
    examples: ['orca game decision list', 'orca game decision list --ticket ORCA-12 --all --json']
  },
  {
    path: ['game', 'decision', 'done'],
    summary: 'Close a pending follow-up by its id',
    usage: 'orca game decision done <id> [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'id'],
    positionalArgs: ['id'],
    notes: ['The same id again is a no-op; a decision that is not a follow-up is refused.'],
    examples: ['orca game decision done dec_1a2b3c4d5e6f']
  }
]

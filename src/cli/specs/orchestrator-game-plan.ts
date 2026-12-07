import type { CommandSpec } from '../args'
import { GLOBAL_FLAGS } from '../args'

/** The lead's per-ticket effort plan, the Orca steward's prior (ORCA-1242). */
export const ORCHESTRATOR_GAME_PLAN_COMMAND_SPECS: CommandSpec[] = [
  {
    path: ['game', 'plan'],
    summary: "Read or write a ticket's effort plan: the model and effort for each phase, and why",
    usage: 'orca game plan <ticket> [--phase <name:model:effort:why> ...] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'ticket', 'phase'],
    positionalArgs: ['ticket'],
    notes: [
      'Without --phase it prints the plan. With one or more --phase it replaces the whole plan, in the order given; only the lead writes it.',
      'Phases: map, design, implement, test-fix, captures, pr-ci. Models are Claude ids, with or without `claude-` (opus-5-5). Efforts: low, medium, high, xhigh, max. The why may hold colons.',
      "`orca game launch` seeds every Claude member with its kind's default (`--kind`, else read from the title), on a pinned model too; a relaunch never replaces a plan the lead wrote.",
      "On a paired host the member reads the plan its launch carried, when that host's Orca keeps plans.",
      'A member reads its own plan with the same command.'
    ],
    examples: [
      'orca game plan ORCA-12',
      'orca game plan ORCA-12 --phase "map:opus-5-5:medium:map the relay" --phase "implement:opus-5-5:high:risky path src/main/runtime" --phase "pr-ci:opus-5-5:low:watch CI"'
    ]
  },
  {
    path: ['game', 'steward-log'],
    summary:
      "Print the Orca steward's decisions for a ticket: moment, phase, model and effort moves, and why",
    usage: 'orca game steward-log <ticket> [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'ticket'],
    positionalArgs: ['ticket'],
    notes: [
      "Each member pane's steward sends its latest decisions on its state poll; Orca appends them, oldest first, to one log per project and ticket.",
      'A decision marked "not applied" was made while another router or a person\'s /model was in charge.'
    ],
    examples: ['orca game steward-log ORCA-12', 'orca game steward-log ORCA-12 --json']
  },
  {
    path: ['game', 'steward-report'],
    summary:
      "Print what the steward saved and whether lowering a phase's model or effort was followed by rework, for a ticket or the whole project",
    usage: 'orca game steward-report [<ticket>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'ticket'],
    positionalArgs: ['ticket'],
    notes: [
      "Each steward decision carries the member's main-loop usage since the one before: input, output, cache read and cache write, by phase and served model.",
      "The baseline is the model the session started on, priced from the same table as the steward's switch costs; every figure is an estimate.",
      'A subscription login shows the share of plan usage saved, not dollars.',
      "With a ticket it also lists the member's phase runs: the pick each ran on, whether that was below the session's launch model or effort, and the rework Orca saw on the PR after it (CI red, changes requested, new review threads, reopened).",
      'With no ticket it sums every ticket in the project per phase: the saving, and the share of lowered and kept runs followed by rework, counted only on tickets whose PR merged or closed.'
    ],
    examples: [
      'orca game steward-report',
      'orca game steward-report ORCA-12',
      'orca game steward-report ORCA-12 --json'
    ]
  }
]

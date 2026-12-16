import type { CommandSpec } from '../args'
import { GLOBAL_FLAGS } from '../args'

const MEMBER_KEY =
  'A key names one member as in `game stop`: its ticket, name, pane key or dispatch id. A key that names none or several, a session this lead did not launch, or a member whose agent is not running is refused and nothing is sent.'

/** The lead steers one live member in place: a message, an interrupt, a model (ORCA-1672). */
export const ORCHESTRATOR_GAME_STEER_COMMAND_SPECS: CommandSpec[] = [
  {
    path: ['game', 'say'],
    summary: "Type a message into one member's agent as a prompt, queued if it is mid-turn",
    usage: 'orca game say <member> <text> [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'member', 'text'],
    positionalArgs: ['member', 'text'],
    notes: [
      MEMBER_KEY,
      'A working member gets it as its next prompt; one waiting on a question or dialog gets nothing, so the text never answers it.',
      'Works on a member of a paired host the same way.'
    ],
    examples: ['orca game say ORCA-12 "Rebase on main before you push"']
  },
  {
    path: ['game', 'interrupt'],
    summary: "End one member's turn with one Esc; its session stays open",
    usage: 'orca game interrupt <member> [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'member'],
    positionalArgs: ['member'],
    notes: [
      MEMBER_KEY,
      'Only a working member gets the Esc; one that is idle or waiting gets nothing.',
      'Follow it with `orca game say` to tell the member what to do instead.'
    ],
    examples: ['orca game interrupt ORCA-12']
  },
  {
    path: ['game', 'model'],
    summary: "Switch one Claude member's model, and its effort, for its session only",
    usage: 'orca game model <member> <model> [--effort <level>] [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'member', 'model', 'effort'],
    positionalArgs: ['member', 'model'],
    notes: [
      MEMBER_KEY,
      "Drives the member's /model menu with its 'this session only' key: the account's default model is never changed.",
      'Models: a full Claude id (claude-opus-5-5, claude-opus-5-5[1m]) or an alias (opus, sonnet, haiku, fable, default). A full id whose family row serves another version is refused.',
      'Efforts: low, medium, high, xhigh, max. A member mid-turn, waiting on a question, or not on Claude is refused; interrupt it first or wait.'
    ],
    examples: [
      'orca game model ORCA-12 claude-sonnet-5-5',
      'orca game model ORCA-12 opus --effort high'
    ]
  }
]

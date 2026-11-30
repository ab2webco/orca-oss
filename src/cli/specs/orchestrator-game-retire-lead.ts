import type { CommandSpec } from '../args'
import { GLOBAL_FLAGS } from '../args'

/** Retiring a lead whose agent is gone, so Orca stops listing and reopening it (ORCA-1479). */
export const ORCHESTRATOR_GAME_RETIRE_LEAD_COMMAND_SPECS: CommandSpec[] = [
  {
    path: ['game', 'retire-lead'],
    summary:
      'Retire a lead whose agent no longer runs: Orca stops listing it, forgets its kept conversation and frees its members',
    usage: 'orca game retire-lead <handle|label|project> [--json]',
    allowedFlags: [...GLOBAL_FLAGS, 'lead'],
    positionalArgs: ['lead'],
    notes: [
      'Names one lead by its terminal handle, pane key, label or project; a name several leads share is refused with each one.',
      "Refused while the lead's agent runs in its pane, or its kept conversation runs in any pane. A pane Orca cannot read, such as an SSH pane whose relay is down, can be retired. Right after a restart, a lead still being restored is refused.",
      "Orca drops it from `orca game leads` and the Team panel, forgets its kept conversation so Reopen team and the next `orca game lead` start fresh, and ends its Runs, so its members show to the current lead as an earlier lead's, which `orca game remove` clears."
    ],
    examples: ['orca game retire-lead "Run home"', 'orca game retire-lead orca-oss --json']
  }
]

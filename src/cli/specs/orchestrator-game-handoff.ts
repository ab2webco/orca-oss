import { GLOBAL_FLAGS, type CommandSpec } from '../args'

export const ORCHESTRATOR_GAME_HANDOFF_COMMAND_SPECS: CommandSpec[] = [
  {
    path: ['game', 'handoff'],
    summary: "Write the lead's handoff for the next lead from Orca's state, kept on the Orca host",
    usage: 'orca game handoff [--json]',
    allowedFlags: [...GLOBAL_FLAGS],
    notes: [
      "Built from the fleet, the project's PRs and merge queue, the owner questions and the decision trail, never from the lead's memory.",
      'Each member with its host, terminal handle, branch, PR and next step; a member with a branch and no PR is named, since its commits may exist only in its worktree.',
      "Also the paused members, who waits on whom, the project's standing rules from orca.yaml, pending follow-ups and recent decisions.",
      "Saved as one Markdown file per project under the Orca host's app data (orchestrator-game-handoffs), never in the repo; a later handoff replaces it. An Orca without the store prints it unsaved.",
      'Only the lead writes one; a member is refused.'
    ],
    examples: ['orca game handoff', 'orca game handoff --json']
  },
  {
    path: ['game', 'rotate-lead'],
    summary: 'Hand the lead over to a fresh lead in a new tab, then close this pane',
    usage: 'orca game rotate-lead [--json]',
    allowedFlags: [...GLOBAL_FLAGS],
    notes: [
      "Run it from the live lead's own pane. Orca opens a Claude Agent Teams tab in the lead's worktree that runs /orca-game:lead fresh, so the new lead takes over this lead's Run.",
      "The new tab opens on this lead's Claude account; when it cannot, the output and the person's Inbox name the account it got and why.",
      'This pane closes only after the new lead registered, and never while text is typed in its input box: then it stays open and says so.',
      "Write the handoff first with orca game handoff; at the project's compactionLimit the lead watch does both."
    ],
    examples: ['orca game rotate-lead']
  }
]

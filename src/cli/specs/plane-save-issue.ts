import type { CommandSpec } from '../args'
import { GLOBAL_FLAGS } from '../args'

export const CLOSE_GATE_NOTE =
  'A move into a Done or Cancelled state is refused while the ticket has an open PR, a live member or a pending wait; --force --reason "<why>" closes it anyway and writes the reason to the decision log.'

export const PLANE_SAVE_ISSUE_COMMAND_SPECS: CommandSpec[] = [
  {
    path: ['plane', 'save-issue'],
    summary: 'Update Plane work item fields in one partial write',
    usage:
      'orca plane save-issue [<id>] [--current] [--project <id>] [--title <title>] [--body <text> | --body-file <path|->] [--state <state>] [--assignee me|<userId>|null] [--priority none|low|medium|high|urgent] [--label <labelId>]... [--parent <id>|null] [--start-date <YYYY-MM-DD>] [--target-date <YYYY-MM-DD>] [--force --reason <why>] [--workspace <id>] [--json]',
    allowedFlags: [
      ...GLOBAL_FLAGS,
      'current',
      'project',
      'title',
      'body',
      'body-file',
      'state',
      'assignee',
      'priority',
      'label',
      'parent',
      'start-date',
      'target-date',
      'force',
      'reason',
      'workspace',
      'id'
    ],
    positionalArgs: ['id'],
    examples: [
      'orca plane save-issue PROJ-12 --project <projectId> --state "In Review" --assignee me --json',
      'orca plane save-issue --current --state "In Review" --assignee me --json'
    ],
    notes: [
      'Repeated --label replaces the full label set with the provided label ids.',
      '--body/--body-file set the description (Markdown; --body-file - reads stdin).',
      '--parent takes a work item id/identifier; pass --parent null to clear it.',
      'Pass --current instead of <id> to target the work item linked to the current worktree. --project is optional and accepts the project identifier or UUID.',
      CLOSE_GATE_NOTE
    ]
  }
]

import React from 'react'
import { Info } from 'lucide-react'
import { translate } from '@/i18n/i18n'
import type { TuiAgent } from '../../../../shared/tui-agent'
import type { TuiAgentDetectionRuntime } from '../../../../shared/tui-agent-config'

export type ClaudeAgentTeamsHintReason = 'turned-off-by-import' | 'needs-claude'

/** Why Agent Teams is missing from the agent picker, when the user can fix it; null otherwise. */
export function resolveClaudeAgentTeamsHint(args: {
  detectedIds: ReadonlySet<string> | null
  disabledAgents: readonly TuiAgent[]
  disabledByImport: boolean | undefined
  runtime: TuiAgentDetectionRuntime | null
}): ClaudeAgentTeamsHintReason | null {
  // Why: Windows and WSL run Agent Teams in-process, so neither reason applies there.
  if (args.detectedIds === null || args.runtime === 'win32' || args.runtime === 'wsl') {
    return null
  }
  // Why only the import's off: an off the user chose is theirs to keep, without a nudge (ORCA-695).
  if (args.disabledByImport === true && args.disabledAgents.includes('claude-agent-teams')) {
    return 'turned-off-by-import'
  }
  if (!args.detectedIds.has('claude-agent-teams') && !args.detectedIds.has('claude')) {
    return 'needs-claude'
  }
  return null
}

export function ClaudeAgentTeamsAvailabilityHint({
  reason
}: {
  reason: ClaudeAgentTeamsHintReason | null
}): React.JSX.Element | null {
  if (!reason) {
    return null
  }
  return (
    <div
      className="flex items-start gap-1.5 pb-3 pl-10 text-[11px] text-muted-foreground"
      data-claude-agent-teams-hint={reason}
    >
      <Info className="mt-px size-3 shrink-0" />
      <span className="min-w-0">
        {reason === 'turned-off-by-import'
          ? translate(
              'auto.components.settings.ClaudeAgentTeamsAvailabilityHint.turnedOffByImport',
              'Turned off when Orca loaded settings from an older version. Turn it on to use it in the agent picker.'
            )
          : translate(
              'auto.components.settings.ClaudeAgentTeamsAvailabilityHint.needsClaude',
              'Needs Claude Code. Install the claude CLI, then refresh this list.'
            )}
      </span>
    </div>
  )
}

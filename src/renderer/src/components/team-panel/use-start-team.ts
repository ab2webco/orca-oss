import { useCallback } from 'react'
import { toast } from 'sonner'
import { useAppStore } from '@/store'
import { translate } from '@/i18n/i18n'
import { launchAgentInNewTab } from '@/lib/launch-agent-in-new-tab'
import { useLeadStartPending } from './lead-start-pending'

export type TeamStartStep = 'lead' | 'setup'

// Why constants: the orca-game skills answer these as typed, in every language.
const PROMPT: Record<TeamStartStep, string> = {
  lead: '/orca-game:lead',
  setup: '/orca-game:setup'
}

export type StartTeam = (step: TeamStartStep, claudeAccountId?: string | null) => void

/**
 * Starts the lead, or the project's game setup, in a new Claude tab of the active workspace, on the
 * given managed account or the system login; null with no workspace open.
 */
export function useStartTeam(): StartTeam | null {
  const worktreeId = useAppStore((s) => s.activeWorktreeId)
  const groupId = useAppStore((s) =>
    s.activeWorktreeId ? (s.activeGroupIdByWorktree[s.activeWorktreeId] ?? null) : null
  )
  const start = useCallback(
    (step: TeamStartStep, claudeAccountId: string | null = null) => {
      if (!worktreeId || !groupId) {
        return
      }
      const result = launchAgentInNewTab({
        agent: 'claude-agent-teams',
        worktreeId,
        groupId,
        prompt: PROMPT[step],
        // Why argv: typed after start, the command sat in Claude's slash menu unsent (owner, ORCA-1652).
        promptOnArgv: true,
        ...(claudeAccountId ? { claudeAccountId } : {})
      })
      if (result && step === 'lead') {
        useLeadStartPending.getState().mark(worktreeId)
      }
      if (!result) {
        toast.error(
          translate(
            'auto.components.tab.bar.QuickLaunchButton.465e432ef1',
            'Could not build launch command for {{value0}}.',
            { value0: 'Claude Agent Teams' }
          )
        )
      }
    },
    [groupId, worktreeId]
  )
  return worktreeId && groupId ? start : null
}

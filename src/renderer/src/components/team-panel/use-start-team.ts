import { useCallback } from 'react'
import { toast } from 'sonner'
import { useAppStore } from '@/store'
import { translate } from '@/i18n/i18n'
import { launchAgentInNewTab } from '@/lib/launch-agent-in-new-tab'
import { localHostDisplayLabel } from '@/lib/local-host-display-label'
import {
  useTeamProjectLead,
  useWorktreeProjectName,
  type TeamProjectLead
} from '@/components/team-sidebar/team-project-lead'
import { selectTeamSidebarLead } from '@/components/team-sidebar/TeamSidebarLeads'
import { useLeadStartPending } from './lead-start-pending'

export type TeamStartStep = 'lead' | 'setup'

// Why constants: the orca-game skills answer these as typed, in every language.
const PROMPT: Record<TeamStartStep, string> = {
  lead: '/orca-game:lead',
  setup: '/orca-game:setup'
}

/** `anyway`: the person chose to start here although a host could not say whether it runs a lead. */
export type StartTeamOptions = { anyway?: boolean }

export type StartTeam = (
  step: TeamStartStep,
  claudeAccountId?: string | null,
  options?: StartTeamOptions
) => void

/** Why a lead start is refused: the project's lead on another host, or a host that did not answer. */
function refuseSecondLead(projectName: string, projectLead: TeamProjectLead): boolean {
  if (projectLead.kind === 'lead') {
    const { lead } = projectLead
    toast.info(
      translate('teamSidebar.projectLead.refused', '{{project}} already has a lead on {{host}}', {
        project: projectName,
        host: lead.hostLabel ?? localHostDisplayLabel()
      }),
      {
        action: {
          label: translate('teamSidebar.projectLead.goTo', 'Go to the lead'),
          onClick: () => selectTeamSidebarLead(lead)
        }
      }
    )
    return true
  }
  if (projectLead.kind === 'unread' || projectLead.kind === 'checking') {
    toast.warning(
      translate(
        'teamSidebar.projectLead.unreadRefused',
        'Could not check whether another host runs a lead for {{project}}',
        { project: projectName }
      )
    )
    return true
  }
  return false
}

/**
 * Starts the lead, or the project's game setup, in a new Claude tab of the active workspace, on the
 * given managed account or the system login; null with no workspace open.
 */
export function useStartTeam(): StartTeam | null {
  const worktreeId = useAppStore((s) => s.activeWorktreeId)
  const groupId = useAppStore((s) =>
    s.activeWorktreeId ? (s.activeGroupIdByWorktree[s.activeWorktreeId] ?? null) : null
  )
  const projectName = useWorktreeProjectName(worktreeId)
  const projectLead = useTeamProjectLead(projectName)
  const start = useCallback(
    (
      step: TeamStartStep,
      claudeAccountId: string | null = null,
      options: StartTeamOptions = {}
    ) => {
      if (!worktreeId || !groupId) {
        return
      }
      // Why here: every Start in the window passes through this one call (ORCA-1783, D8).
      if (
        step === 'lead' &&
        !options.anyway &&
        projectName &&
        refuseSecondLead(projectName, projectLead)
      ) {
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
    [groupId, projectLead, projectName, worktreeId]
  )
  return worktreeId && groupId ? start : null
}

import { useCallback } from 'react'
import { toast } from 'sonner'
import { useAppStore } from '@/store'
import { translate } from '@/i18n/i18n'
import { launchAgentInNewTab } from '@/lib/launch-agent-in-new-tab'
import { useLocalHostName } from '@/lib/use-local-host-name'
import {
  useTeamProjectLead,
  useWorktreeProject,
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

export type StartTeam = (step: TeamStartStep, claudeAccountId?: string | null) => void

/** Why a lead start is refused: the project's lead on any host, or a host still answering. */
function refuseSecondLead(
  projectName: string,
  projectLead: TeamProjectLead,
  localHostName: string
): boolean {
  if (projectLead.kind === 'lead') {
    const { lead } = projectLead
    toast.info(
      translate('teamSidebar.projectLead.refused', '{{project}} already has a lead on {{host}}', {
        project: projectName,
        host: lead.hostLabel ?? localHostName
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
  if (projectLead.kind === 'checking') {
    toast.info(translate('teamSidebar.projectLead.checking', 'Checking the other hosts…'))
    return true
  }
  return false
}

/** A host that did not answer is unknown, not a lead: the start goes on, and says which host it could not see. */
function noteUnreadHosts(projectLead: TeamProjectLead): void {
  if (projectLead.kind === 'unread') {
    toast.info(
      translate(
        'teamSidebar.projectLead.startedUnread',
        '{{hosts}} did not answer, so a lead there would not show',
        { hosts: projectLead.hosts.join(', ') }
      )
    )
  }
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
  const project = useWorktreeProject(worktreeId)
  const projectLead = useTeamProjectLead(project)
  const localHostName = useLocalHostName()
  const start = useCallback(
    (step: TeamStartStep, claudeAccountId: string | null = null) => {
      if (!worktreeId || !groupId) {
        return
      }
      // Why here: every Start in the window passes through this one call (ORCA-1783, D8).
      if (
        step === 'lead' &&
        project &&
        refuseSecondLead(project.name, projectLead, localHostName)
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
        noteUnreadHosts(projectLead)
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
    [groupId, localHostName, projectLead, project, worktreeId]
  )
  return worktreeId && groupId ? start : null
}

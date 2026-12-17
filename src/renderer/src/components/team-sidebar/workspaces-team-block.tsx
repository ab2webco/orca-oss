import React from 'react'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '@/store'
import { useTeamPanelModel } from '@/components/team-panel/use-team-panel-model'
import { useHasGameLeadHandle } from '@/components/team-panel/game-lead-handles'
import { useStartTeam } from '@/components/team-panel/use-start-team'
import type { TeamPanelGameModel } from '../../../../shared/team-panel-model-types'
import { useTeamSidebarLeads } from './use-team-sidebar-leads'
import { useTeamSidebarQuestions } from './use-team-sidebar-questions'
import { useOtherProjectQuestions } from './use-other-project-questions'
import { openLeadInbox, useTeamInboxVisible } from './team-sidebar-lead-home'
import { TeamSidebarNeedsYouLine } from './team-sidebar-home-links'
import { TeamSidebarOverviewRow } from './team-sidebar-overview-row'
import { TeamSidebarNoLeadConnected } from './team-sidebar-no-lead'
import { selectTeamSidebarLead, WorkspacesLeads } from './TeamSidebarLeads'
import { useTeamProjectLead, useWorktreeProject } from './team-project-lead'
import { TeamLeadMembers } from './team-lead-members'
import type { TeamSidebarProjectRow } from './use-team-sidebar-projects'

const NO_PROJECT_ROWS: readonly TeamSidebarProjectRow[] = []

/** The open project's team read only while a lead runs, so no game.state read starts without one. */
function useOpenTeam(): { team: TeamPanelGameModel | null; reading: boolean } {
  const { section } = useTeamPanelModel({ background: true })
  return {
    team: section.kind === 'ready' && section.value.kind === 'team' ? section.value : null,
    reading: section.kind === 'loading'
  }
}

function TeamBlock({
  team,
  reading
}: {
  team: TeamPanelGameModel | null
  reading: boolean
}): React.JSX.Element {
  const leads = useTeamSidebarLeads()
  const leadWorktreeId = team?.lead.worktreeId ?? null
  const { questions } = useTeamSidebarQuestions(leadWorktreeId)
  const othersAsk = useOtherProjectQuestions(leadWorktreeId).length > 0
  const inboxVisible = useTeamInboxVisible()
  // Why: a lead whose workspace this list holds nests its team in that card; any other draws it here.
  const leadListed = useAppStore((s) =>
    leadWorktreeId ? Boolean(s.getKnownWorktreeById(leadWorktreeId)) : false
  )
  const activeWorktreeId = useAppStore((s) => s.activeWorktreeId)
  const projectLeadState = useTeamProjectLead(useWorktreeProject(activeWorktreeId))
  const projectLead = !team && projectLeadState.kind === 'lead' ? projectLeadState.lead : null
  const startTeam = useStartTeam()
  return (
    <>
      <TeamSidebarOverviewRow teams={leads.length} othersAsk={othersAsk} />
      {team && questions.length > 0 && !inboxVisible ? (
        <TeamSidebarNeedsYouLine
          questions={questions}
          onOpen={() =>
            openLeadInbox(
              { paneKey: team.lead.paneKey, worktreeId: team.lead.worktreeId },
              'pending'
            )
          }
        />
      ) : null}
      {team && !leadListed ? <TeamLeadMembers team={team} showLead /> : null}
      {team || reading ? null : (
        <TeamSidebarNoLeadConnected
          compact
          projectRows={NO_PROJECT_ROWS}
          projectLead={projectLead}
          projectLeadState={projectLeadState}
          onStart={startTeam ? (accountId) => startTeam('lead', accountId) : null}
          onSetUp={startTeam ? () => startTeam('setup') : null}
          onSelectLead={selectTeamSidebarLead}
        />
      )}
      <WorkspacesLeads excludeKey={projectLead?.key ?? null} />
    </>
  )
}

function OpenTeamBlock(): React.JSX.Element {
  const { team, reading } = useOpenTeam()
  return <TeamBlock team={team} reading={reading} />
}

/**
 * The one list's top (ORCA-1783): All teams with what needs you, the open project's lead state with
 * Start when it has none, and every other project's lead; a lead's members nest in its workspace.
 */
export function WorkspacesTeamBlock(): React.JSX.Element {
  // Why: the sidebar is a memo boundary; this block must relabel on a language switch.
  useTranslation()
  const hasLead = useHasGameLeadHandle()
  return (
    <div
      data-workspaces-team=""
      className="flex shrink-0 flex-col border-b border-worktree-sidebar-border pb-1 empty:hidden"
    >
      {hasLead ? <OpenTeamBlock /> : <TeamBlock team={null} reading={false} />}
    </div>
  )
}

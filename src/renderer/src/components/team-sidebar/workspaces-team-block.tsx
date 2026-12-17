import React from 'react'
import { useTranslation } from 'react-i18next'
import { translate } from '@/i18n/i18n'
import { useAppStore } from '@/store'
import { Button } from '@/components/ui/button'
import { useTeamPanelModel } from '@/components/team-panel/use-team-panel-model'
import { useHasGameLeadHandle } from '@/components/team-panel/game-lead-handles'
import { useStartTeam } from '@/components/team-panel/use-start-team'
import { useTeamPanelSoloModel } from '@/components/team-panel/use-team-panel-solo-model'
import { TeamReadNoticeConnected } from '@/components/team-panel/team-panel-read-error'
import type {
  TeamPanelGameModel,
  TeamPanelSoloModel
} from '../../../../shared/team-panel-model-types'
import { useTeamLeadReads, useTeamSidebarLeads } from './use-team-sidebar-leads'
import { useTeamSidebarQuestions } from './use-team-sidebar-questions'
import { useOtherProjectQuestions } from './use-other-project-questions'
import { openLeadInbox, useLeadHomeVisible, useTeamInboxVisible } from './team-sidebar-lead-home'
import { TeamSidebarNeedsYouLine } from './team-sidebar-home-links'
import { TeamSidebarOverviewRow } from './team-sidebar-overview-row'
import { TeamSidebarNoLeadConnected } from './team-sidebar-no-lead'
import { selectTeamSidebarLead, WorkspacesLeads } from './TeamSidebarLeads'
import { useTeamProjectLead, useWorktreeProject } from './team-project-lead'
import { TeamLeadMembers } from './team-lead-members'
import { TeamSidebarSolo } from './team-sidebar-solo'
import { TeamSkeletonRows } from './team-sidebar-skeleton'
import { workspacesTeamBlockPart } from './workspaces-team-block-part'
import { openTeamsOverview } from './teams-home-open'
import type { TeamSidebarProjectRow } from './use-team-sidebar-projects'

const NO_PROJECT_ROWS: readonly TeamSidebarProjectRow[] = []

type OpenTeam = {
  team: TeamPanelGameModel | null
  /** This window's own sessions when the project has no team: their questions stay here. */
  solo: TeamPanelSoloModel | null
  reading: boolean
  /** A failed read is no answer about the team, so it never offers Start. */
  error: { message: string; retry: (() => void) | null } | null
}

/** The open project's team read only while a lead runs, so no game.state read starts without one. */
function useOpenTeam(): OpenTeam {
  const { section, retry } = useTeamPanelModel({ background: true })
  const value = section.kind === 'ready' ? section.value : null
  return {
    team: value?.kind === 'team' ? value : null,
    solo: value?.kind === 'solo' ? value : null,
    reading: section.kind === 'loading',
    error: section.kind === 'error' ? { message: section.message, retry } : null
  }
}

function TeamReadFailed({ error }: { error: NonNullable<OpenTeam['error']> }): React.JSX.Element {
  return (
    <div data-team-sidebar-notice="" className="flex flex-col gap-1 px-4 py-2 text-xs">
      <p className="font-medium text-foreground">
        {translate('teamSidebar.error.title', 'The team could not be read')}
      </p>
      <p className="break-words text-muted-foreground">{error.message}</p>
      {error.retry ? (
        <Button
          type="button"
          variant="outline"
          size="xs"
          className="mt-1 self-start"
          onClick={error.retry}
        >
          {translate('teamSidebar.error.retry', 'Retry')}
        </Button>
      ) : null}
    </div>
  )
}

/** The team's own questions open its Bandeja; with none, other projects' open All teams. */
function TeamNeedsYou({ team }: { team: TeamPanelGameModel }): React.JSX.Element | null {
  const leadWorktreeId = team.lead.worktreeId
  const { questions } = useTeamSidebarQuestions(leadWorktreeId)
  const others = useOtherProjectQuestions(leadWorktreeId)
  const inboxVisible = useTeamInboxVisible()
  if (questions.length === 0) {
    return <TeamSidebarNeedsYouLine questions={others} elsewhere onOpen={openTeamsOverview} />
  }
  return inboxVisible ? null : (
    <TeamSidebarNeedsYouLine
      questions={questions}
      onOpen={() =>
        openLeadInbox({ paneKey: team.lead.paneKey, worktreeId: leadWorktreeId }, 'pending')
      }
    />
  )
}

function TeamPart({ team }: { team: TeamPanelGameModel }): React.JSX.Element {
  const homeVisible = useLeadHomeVisible()
  // Why: a lead whose workspace this list holds nests its team in that card; any other draws it here.
  const leadListed = useAppStore((s) =>
    team.lead.worktreeId ? Boolean(s.getKnownWorktreeById(team.lead.worktreeId)) : false
  )
  return (
    <>
      {/* Why the same notice as the lead's Home: a failed read reads alike in both (ORCA-1652). */}
      {homeVisible ? null : <TeamReadNoticeConnected />}
      <TeamNeedsYou team={team} />
      {leadListed ? null : <TeamLeadMembers team={team} showLead />}
    </>
  )
}

function NoTeamPart({ solo }: { solo: TeamPanelSoloModel | null }): React.JSX.Element {
  const activeWorktreeId = useAppStore((s) => s.activeWorktreeId)
  const projectLeadState = useTeamProjectLead(useWorktreeProject(activeWorktreeId))
  const projectLead = projectLeadState.kind === 'lead' ? projectLeadState.lead : null
  const startTeam = useStartTeam()
  return (
    <>
      {solo ? <TeamSidebarSolo model={solo} /> : null}
      <TeamSidebarNoLeadConnected
        compact
        projectRows={NO_PROJECT_ROWS}
        projectLead={projectLead}
        projectLeadState={projectLeadState}
        onStart={startTeam ? (accountId) => startTeam('lead', accountId) : null}
        onSetUp={startTeam ? () => startTeam('setup') : null}
        onSelectLead={selectTeamSidebarLead}
      />
      <WorkspacesLeads excludeKey={projectLead?.key ?? null} />
    </>
  )
}

function TeamBlock({ team, solo, reading, error }: OpenTeam): React.JSX.Element {
  const leads = useTeamSidebarLeads()
  const othersAsk = useOtherProjectQuestions(team?.lead.worktreeId ?? null).length > 0
  let part: React.JSX.Element
  if (team) {
    part = (
      <>
        <TeamPart team={team} />
        <WorkspacesLeads />
      </>
    )
  } else if (reading) {
    part = (
      <>
        <div data-team-sidebar-loading="" className="px-2">
          <TeamSkeletonRows
            count={1}
            label={translate('teamSidebar.loading', 'Reading the team…')}
          />
        </div>
        <WorkspacesLeads />
      </>
    )
  } else if (error) {
    part = (
      <>
        <TeamReadFailed error={error} />
        <WorkspacesLeads />
      </>
    )
  } else {
    part = <NoTeamPart solo={solo} />
  }
  return (
    <>
      <TeamSidebarOverviewRow teams={leads.length} othersAsk={othersAsk} />
      {part}
    </>
  )
}

function OpenTeamBlock(): React.JSX.Element {
  return <TeamBlock {...useOpenTeam()} />
}

function NoLeadBlock(): React.JSX.Element {
  return <TeamBlock team={null} solo={useTeamPanelSoloModel(true)} reading={false} error={null} />
}

function CheckingBlock(): React.JSX.Element {
  return <TeamBlock team={null} solo={null} reading error={null} />
}

/**
 * The one list's top (ORCA-1783): All teams with what needs you, the open project's lead state with
 * Start when it has none, and every other project's lead; a lead's members nest in its workspace.
 */
export function WorkspacesTeamBlock(): React.JSX.Element {
  // Why: the sidebar is a memo boundary; this block must relabel on a language switch.
  useTranslation()
  const crowned = useHasGameLeadHandle()
  const project = useWorktreeProject(useAppStore((s) => s.activeWorktreeId))
  const projectLead = useTeamProjectLead(project)
  const reads = useTeamLeadReads()
  const sessionReady = useAppStore((s) => s.workspaceSessionReady)
  const part = workspacesTeamBlockPart({
    crowned,
    projectLead,
    leadHostId: project?.leadHostId ?? null,
    ownRead: reads.find((read) => read.hostId === project?.leadHostId)?.state ?? null,
    sessionReady
  })
  return (
    // Why its own scroll: many questions or a team drawn here must never push the list out of the panel.
    <div
      data-workspaces-team=""
      className="worktree-sidebar-scrollbar flex max-h-[45%] shrink-0 flex-col overflow-y-auto border-b border-worktree-sidebar-border pb-1 empty:hidden"
    >
      {part === 'team' ? (
        <OpenTeamBlock />
      ) : part === 'checking' ? (
        <CheckingBlock />
      ) : (
        <NoLeadBlock />
      )}
    </div>
  )
}

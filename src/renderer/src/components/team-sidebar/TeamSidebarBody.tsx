import React, { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '@/store'
import { translate } from '@/i18n/i18n'
import { Button } from '@/components/ui/button'
import { useNow } from '@/components/dashboard/useNow'
import { useLocalHostName } from '@/lib/use-local-host-name'
import { useTeamSidebarHostLabel } from './team-sidebar-host-label'
import { getRepoExecutionHostId, LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host'
import { useTeamPanelModel } from '@/components/team-panel/use-team-panel-model'
import { useTeamPanelLook } from '@/components/team-panel/use-team-panel-look'
import { teamQueueEntriesOf } from '@/components/team-panel/team-panel-queue-section'
import type { TeamMachine, TeamPanelGameModel } from '../../../../shared/team-panel-model-types'
import { teamSidebarHostGroups, teamSidebarProjects } from './team-sidebar-model'
import { useTeamSidebarQuestions } from './use-team-sidebar-questions'
import { useTeamSidebarStore } from './team-sidebar-store'
import { selectTeamSidebarRow } from './team-sidebar-follow'
import { useRestoreTeamSelection } from './use-restore-team-selection'
import { useStartTeam } from '@/components/team-panel/use-start-team'
import { TeamSidebarAddMenu } from './TeamSidebarAddMenu'
import { selectTeamSidebarLead, TeamSidebarLeads } from './TeamSidebarLeads'
import { useTeamSidebarLeads } from './use-team-sidebar-leads'
import {
  openLeadInbox,
  openLeadTab,
  useLeadHomeVisible,
  useTeamInboxVisible
} from './team-sidebar-lead-home'
import { TeamSidebarNeedsYouLine, TeamSidebarQueueLink } from './team-sidebar-home-links'
import { TeamSkeletonRows } from './team-sidebar-skeleton'
import { TeamSidebarSolo } from './team-sidebar-solo'
import { TeamSidebarProjectSettings } from './team-sidebar-project-settings'
import { AgentFacePainter } from './agent-face-painter'
import { useTeamSceneStyle } from '@/components/team-scene/use-team-scene-style'
import { TeamReadNoticeConnected } from '@/components/team-panel/team-panel-read-error'
import { teamSidebarProjectLead, type TeamSidebarLeadRow } from './team-sidebar-leads'
import { TeamSidebarNoLeadConnected } from './team-sidebar-no-lead'
import { TeamSidebarAgents, TeamSidebarProjects } from './team-sidebar-sections'

/** The rows' faces draw with the scene's painter in the Game look, as the lead's Home draws them. */
function TeamViewFaces({
  team,
  game,
  children
}: {
  team: TeamPanelGameModel
  game: boolean
  children: React.ReactNode
}): React.JSX.Element {
  const style = useTeamSceneStyle()
  return game ? (
    <AgentFacePainter team={team} style={style}>
      {children}
    </AgentFacePainter>
  ) : (
    <>{children}</>
  )
}

function TeamView({
  team,
  leads
}: {
  team: TeamPanelGameModel
  leads: readonly TeamSidebarLeadRow[]
}): React.JSX.Element {
  const look = useTeamPanelLook({ background: true })
  const now = useNow(30_000)
  const localHostName = useLocalHostName()
  const selection = useTeamSidebarStore((s) => s.selection)
  const leadWorktreeId = team.lead.worktreeId
  const read = useTeamSidebarQuestions(leadWorktreeId)
  const questions = read.questions
  const homeVisible = useLeadHomeVisible()
  const inboxVisible = useTeamInboxVisible()
  const queue = teamQueueEntriesOf(team)
  const leadRef = { paneKey: team.lead.paneKey, worktreeId: leadWorktreeId }
  useRestoreTeamSelection(team.lead)
  const groups = useMemo(
    () => teamSidebarHostGroups(team.members, localHostName),
    [team.members, localHostName]
  )
  const selectedPaneKey = selection && selection.kind !== 'project' ? selection.paneKey : null
  return (
    <TeamViewFaces team={team} game={look === 'game'}>
      {/* Why the same notice as the lead's Home: a failed read reads alike in both (ORCA-1652). */}
      {homeVisible ? null : <TeamReadNoticeConnected />}
      {/* Why one line: Bandeja is the questions' one home; while it shows them, the left says nothing. */}
      {inboxVisible ? null : (
        <TeamSidebarNeedsYouLine
          questions={questions}
          onOpen={() => openLeadInbox(leadRef, 'pending')}
        />
      )}
      {/* Why two or more: with one lead the Team section already opens on it. */}
      {leads.length > 1 ? (
        <TeamSidebarLeads
          rows={leads}
          openTeamStatus={team.lead.status}
          openLeadName={team.lead.name}
          now={now}
          onSelect={selectTeamSidebarLead}
        />
      ) : null}
      <TeamSidebarAgents
        lead={team.lead}
        showLead={leads.length <= 1}
        groups={groups}
        look={look}
        now={now}
        selectedPaneKey={selectedPaneKey}
        machines={team.machines?.kind === 'ready' ? team.machines.value : NO_MACHINES}
        onSelectLead={() =>
          selectTeamSidebarRow({
            kind: 'lead',
            paneKey: team.lead.paneKey,
            worktreeId: leadWorktreeId
          })
        }
        onSelectMember={(paneKey, worktreeId) =>
          selectTeamSidebarRow({ kind: 'member', paneKey, worktreeId })
        }
      />
      {/* Why PRs: the queue's order is part of the project's PRs, whose one home is that tab. */}
      <TeamSidebarQueueLink count={queue.length} onOpen={() => openLeadTab(leadRef, 'agent-prs')} />
    </TeamViewFaces>
  )
}

type NoticeAction = { label: string; run: () => void; primary?: boolean; disabled?: boolean }

const NO_ACTIONS: readonly NoticeAction[] = []
const NO_MACHINES: readonly TeamMachine[] = []

function Notice({
  title,
  text,
  actions = NO_ACTIONS
}: {
  title: string
  text?: string
  actions?: readonly NoticeAction[]
}): React.JSX.Element {
  return (
    <div
      data-team-sidebar-notice=""
      className="flex flex-col gap-1 px-3 py-4 text-xs text-muted-foreground"
    >
      <p className="text-[13px] font-medium text-foreground">{title}</p>
      {text ? <p className="break-words">{text}</p> : null}
      {actions.length > 0 ? (
        <div className="mt-1.5 flex flex-wrap gap-1.5">
          {actions.map((action) => (
            <Button
              key={action.label}
              type="button"
              variant={action.primary ? 'default' : 'outline'}
              size="xs"
              disabled={action.disabled}
              onClick={action.run}
            >
              {action.label}
            </Button>
          ))}
        </div>
      ) : null}
    </div>
  )
}

/** The Team-first left sidebar body: needs you, the lead and its members by host, the queue, projects. */
export function TeamSidebarBody(): React.JSX.Element {
  // Why: the left sidebar is a memo boundary; without its own subscription the Team view keeps its boot language.
  useTranslation()
  const source = useTeamPanelModel({ background: true })
  const repos = useAppStore((s) => s.repos)
  const worktreesByRepo = useAppStore((s) => s.worktreesByRepo)
  const startTeam = useStartTeam()
  const selection = useTeamSidebarStore((s) => s.selection)
  const hostLabelOf = useTeamSidebarHostLabel()
  const leads = useTeamSidebarLeads()
  const now = useNow(30_000)
  const projects = useMemo(() => {
    const withHosts = repos.map((repo) => {
      const hostId = getRepoExecutionHostId(repo)
      return {
        id: repo.id,
        displayName: repo.displayName,
        hostId,
        hostLabel: hostLabelOf(hostId),
        local: hostId === LOCAL_EXECUTION_HOST_ID
      }
    })
    return teamSidebarProjects(withHosts, worktreesByRepo)
  }, [hostLabelOf, repos, worktreesByRepo])
  const { section } = source
  const team = section.kind === 'ready' && section.value.kind === 'team' ? section.value : null
  // Why: the workspace's host may run no team while the project's lead runs on another (ORCA-1652).
  const projectLead = team ? null : teamSidebarProjectLead(leads)

  let body: React.JSX.Element
  if (team) {
    body = <TeamView team={team} leads={leads} />
  } else if (section.kind === 'loading') {
    body = (
      <div data-team-sidebar-loading="">
        <TeamSkeletonRows label={translate('teamSidebar.loading', 'Reading the team…')} />
      </div>
    )
  } else if (section.kind === 'error') {
    body = (
      <Notice
        title={translate('teamSidebar.error.title', 'The team could not be read')}
        text={section.message}
        actions={
          source.retry
            ? [{ label: translate('teamSidebar.error.retry', 'Retry'), run: source.retry }]
            : NO_ACTIONS
        }
      />
    )
  } else {
    const solo = section.kind === 'ready' && section.value.kind === 'solo' ? section.value : null
    body = (
      <>
        {solo ? <TeamSidebarSolo model={solo} /> : null}
        <TeamSidebarNoLeadConnected
          projectLead={projectLead}
          onStart={startTeam ? (accountId) => startTeam('lead', accountId) : null}
          onSetUp={startTeam ? () => startTeam('setup') : null}
          onSelectLead={selectTeamSidebarLead}
        />
      </>
    )
  }

  return (
    <div data-team-sidebar="" className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-9 shrink-0 items-center gap-2 border-b border-worktree-sidebar-border pl-3 pr-2">
        <span className="text-[13px] font-semibold text-foreground">
          {translate('teamSidebar.rail.team', 'Team')}
        </span>
        <span className="min-w-0 flex-1 truncate text-xs text-muted-foreground">
          {team?.projectName ?? ''}
        </span>
        {/* Why only with no lead: the lead's Home header carries the same settings then. */}
        {team ? null : <TeamSidebarProjectSettings />}
        <TeamSidebarAddMenu leadWorktreeId={team?.lead.worktreeId ?? null} />
      </div>
      <div className="worktree-sidebar-scrollbar min-h-0 flex-1 overflow-y-auto pb-3">
        {/* Why first: the open project's own lead, on another host, leads the view as its team would. */}
        {projectLead ? body : null}
        {/* Why: a project with no lead still lists the other projects' leads, so it is no dead end. */}
        {team ? null : (
          <TeamSidebarLeads
            rows={projectLead ? leads.filter((row) => row.key !== projectLead.key) : leads}
            openTeamStatus={null}
            openLeadName={null}
            now={now}
            onSelect={selectTeamSidebarLead}
          />
        )}
        {projectLead ? null : body}
        <TeamSidebarProjects
          projects={projects}
          selectedRepoId={selection?.kind === 'project' ? selection.repoId : null}
          onSelect={(project) =>
            selectTeamSidebarRow({
              kind: 'project',
              repoId: project.repoId,
              worktreeId: project.latestWorktreeId
            })
          }
        />
      </div>
    </div>
  )
}

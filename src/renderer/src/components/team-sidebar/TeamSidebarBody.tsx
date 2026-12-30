import React, { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '@/store'
import { translate } from '@/i18n/i18n'
import { Button } from '@/components/ui/button'
import { useNow } from '@/components/dashboard/useNow'
import { useTeamReadHostName } from '@/components/team-panel/team-read-host-name'
import { useTeamPanelModel } from '@/components/team-panel/use-team-panel-model'
import { useTeamPanelLook } from '@/components/team-panel/use-team-panel-look'
import { teamQueueEntriesOf } from '@/components/team-panel/team-panel-queue-section'
import type { TeamMachine, TeamPanelGameModel } from '../../../../shared/team-panel-model-types'
import {
  teamMemberSelectionOf,
  teamSidebarHostGroups,
  teamSidebarQuestionsBeyondMembers
} from './team-sidebar-model'
import { useTeamSidebarQuestions } from './use-team-sidebar-questions'
import { useTeamSidebarStore } from './team-sidebar-store'
import { selectTeamSidebarRow } from './team-sidebar-follow'
import { selectTeamSidebarProject } from './team-sidebar-project-pick'
import { useRestoreTeamSelection } from './use-restore-team-selection'
import { useStartTeam } from '@/components/team-panel/use-start-team'
import { TeamSidebarAddMenu } from './TeamSidebarAddMenu'
import { openTeamSidebarLead, selectTeamSidebarLead, TeamSidebarLeads } from './TeamSidebarLeads'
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
import {
  teamSidebarDrawnLead,
  teamSidebarLeadRowsListed,
  teamSidebarProjectLead
} from './team-sidebar-leads'
import { TeamSidebarNoLeadConnected } from './team-sidebar-no-lead'
import {
  TeamSidebarAgents,
  TeamSidebarSectionLabel,
  useGoToLeadShortcut
} from './team-sidebar-sections'
import { leadHomeStatusOf } from './agent-home-lead-status'
import { useTeamSidebarTeamOpen } from './use-team-sidebar-team-open'
import { TeamSidebarProjectsSection } from './team-sidebar-projects'
import { TeamSidebarWorkingNow } from './team-sidebar-working-now'
import { useTeamSidebarProjectRows } from './use-team-sidebar-projects'
import { teamSidebarListedProjects } from './team-sidebar-project-list'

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
  projectName,
  leadKey
}: {
  team: TeamPanelGameModel
  projectName: string
  /** The drawn lead's row key, so its open state is the one its row had; null before the leads read. */
  leadKey: string | null
}): React.JSX.Element {
  const look = useTeamPanelLook({ background: true })
  const now = useNow(30_000)
  const localHostName = useTeamReadHostName()
  const selection = useTeamSidebarStore((s) => s.selection)
  const leadWorktreeId = team.lead.worktreeId
  const read = useTeamSidebarQuestions(leadWorktreeId)
  const questions = read.questions
  const homeVisible = useLeadHomeVisible()
  const inboxVisible = useTeamInboxVisible()
  const queue = teamQueueEntriesOf(team)
  const leadRef = { paneKey: team.lead.paneKey, worktreeId: leadWorktreeId }
  const teamOpen = useTeamSidebarTeamOpen(leadKey ?? projectName, projectName, true)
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
      <TeamSidebarAgents
        lead={team.lead}
        leadState={leadHomeStatusOf(team.lead, team.stopped, team.lead.name).text}
        projectName={projectName}
        open={teamOpen.open}
        onToggle={teamOpen.toggle}
        questionCount={teamSidebarQuestionsBeyondMembers(questions, team.members).length}
        groups={groups}
        look={look}
        now={now}
        selectedPaneKey={selectedPaneKey}
        machines={team.machines?.kind === 'ready' ? team.machines.value : NO_MACHINES}
        onSelectLead={() =>
          selectTeamSidebarRow(
            { kind: 'lead', paneKey: team.lead.paneKey, worktreeId: leadWorktreeId },
            { showTab: true }
          )
        }
        onSelectMember={(card) => selectTeamSidebarRow(teamMemberSelectionOf(card))}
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

/** The Team-first left sidebar body: working now, needs you, the lead and its members by host, the queue, projects. */
export function TeamSidebarBody(): React.JSX.Element {
  // Why: the left sidebar is a memo boundary; without its own subscription the Team view keeps its boot language.
  useTranslation()
  const source = useTeamPanelModel({ background: true })
  const startTeam = useStartTeam()
  const leads = useTeamSidebarLeads()
  const goToLead = useGoToLeadShortcut()
  const now = useNow(30_000)
  const { rows: projectRows, live } = useTeamSidebarProjectRows(leads)
  const activeWorktreeId = useAppStore((s) => s.activeWorktreeId)
  const { section } = source
  const team = section.kind === 'ready' && section.value.kind === 'team' ? section.value : null
  const openRow = activeWorktreeId
    ? projectRows.find((row) => row.worktrees.some((one) => one.id === activeWorktreeId))
    : undefined
  const openKey = openRow?.key ?? team?.projectName ?? null
  // Why: the workspace's host may run no team while the project's lead runs on another (ORCA-1652).
  const projectLead = team ? null : teamSidebarProjectLead(leads)
  const teamLeadPaneKey = team?.lead.paneKey ?? null
  const leadRows = useMemo(
    () => teamSidebarLeadRowsListed(leads, teamLeadPaneKey),
    [leads, teamLeadPaneKey]
  )
  const drawnLead = useMemo(
    () => teamSidebarDrawnLead(leads, teamLeadPaneKey),
    [leads, teamLeadPaneKey]
  )
  // Why: with the open project's leads listed and none drawn, the block's lead is one of the rows.
  const blockLeadCount = team && !drawnLead && leads.some((row) => row.current) ? 0 : 1
  // Why: the open team's lead leads its team block, so the Leads list holds the others (ORCA-1783).
  const otherLeads = useMemo(
    () => (teamLeadPaneKey === null ? leads.filter((row) => !row.current) : leadRows),
    [leadRows, leads, teamLeadPaneKey]
  )
  const leadProjectKeys = useMemo(
    () => new Set(otherLeads.map((row) => row.projectName)),
    [otherLeads]
  )
  const listed = useMemo(
    () => teamSidebarListedProjects(projectRows, openKey, leadProjectKeys),
    [leadProjectKeys, openKey, projectRows]
  )
  // Why Leads and the open project too: the line above them would name a project a row below names.
  const shownBelow = useMemo(
    () =>
      new Set([
        ...leadProjectKeys,
        ...listed.map((row) => row.key),
        ...(openKey === null ? [] : [openKey])
      ]),
    [leadProjectKeys, listed, openKey]
  )

  let body: React.JSX.Element
  if (team) {
    body = (
      <TeamView
        team={team}
        projectName={openRow?.name ?? team.projectName}
        leadKey={drawnLead?.key ?? null}
      />
    )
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
        {/* Why none with a lead: it draws below as its project's team row, never a card (ORCA-1783). */}
        {projectLead ? null : (
          <TeamSidebarNoLeadConnected
            projectRows={projectRows}
            onStart={startTeam ? (accountId) => startTeam('lead', accountId) : null}
            onSetUp={startTeam ? () => startTeam('setup') : null}
          />
        )}
      </>
    )
  }

  return (
    <div data-team-sidebar="" className="flex min-h-0 flex-1 flex-col">
      <div className="flex h-9 shrink-0 items-center gap-2 border-b border-worktree-sidebar-border pl-3 pr-2">
        <span className="text-[13px] font-semibold text-foreground">
          {translate('teamSidebar.rail.team', 'Team')}
        </span>
        {/* Why not with a team: its row below names the project, once (ORCA-1783). */}
        <span
          data-team-sidebar-open-project=""
          className="min-w-0 flex-1 truncate text-xs text-muted-foreground"
        >
          {team ? '' : (openRow?.name ?? '')}
        </span>
        {/* Why only with no lead: the lead's Home header carries the same settings then. */}
        {team ? null : <TeamSidebarProjectSettings />}
        <TeamSidebarAddMenu leadWorktreeId={team?.lead.worktreeId ?? null} />
      </div>
      <div className="worktree-sidebar-scrollbar min-h-0 flex-1 overflow-y-auto pb-3">
        {/* Why every project: every team is one list below it, the open one included (ORCA-1783). */}
        <TeamSidebarWorkingNow
          rows={projectRows}
          shownBelow={shownBelow}
          live={live}
          now={now}
          onSelectLead={openTeamSidebarLead}
        />
        {/* Why one heading over every team: each lead is the same kind of row (ORCA-1783). */}
        {team && otherLeads.length > 0 ? (
          <TeamSidebarSectionLabel
            title={translate('teamSidebar.leads.title', 'Leads')}
            count={otherLeads.length + blockLeadCount}
            shortcuts={goToLead}
          />
        ) : null}
        {/* Why first: the open project, its lead and its team, then everything else (ORCA-1783). */}
        {body}
        <TeamSidebarLeads
          heading={!team}
          rows={leadRows}
          openTeamStatus={null}
          openLeadName={null}
          now={now}
          onSelect={selectTeamSidebarLead}
        />
        <TeamSidebarProjectsSection
          rows={listed}
          live={live}
          now={now}
          onSelect={selectTeamSidebarProject}
        />
      </div>
    </div>
  )
}

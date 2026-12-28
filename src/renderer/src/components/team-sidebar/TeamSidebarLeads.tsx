import React, { useMemo } from 'react'
import { translate } from '@/i18n/i18n'
import { useAppStore } from '@/store'
import type { TeamStatus } from '../../../../shared/team-panel-model-types'
import {
  teamSidebarLeadActiveSince,
  teamSidebarLeadName,
  teamSidebarLeadSelectionOf,
  teamSidebarLeadStatus,
  workspacesLeadRows,
  type TeamSidebarLeadRow
} from './team-sidebar-leads'
import { useGoToLeadShortcut, TeamSidebarSectionLabel } from './team-sidebar-sections'
import { TeamSidebarTeamRow } from './team-sidebar-team-row'
import { TeamSidebarLeadMembers, useTeamSidebarLeadMemberCards } from './team-sidebar-lead-members'
import { teamSidebarLeadTeamShown, teamSidebarOtherLeadState } from './team-sidebar-teams'
import { useTeamSidebarTeamOpen } from './use-team-sidebar-team-open'
import { useTeamSidebarProjectQuestions } from './use-team-sidebar-projects'
import { useNow } from '@/components/dashboard/useNow'
import { useSidebarTeamRosterStore } from '@/components/sidebar/sidebar-team-roster'
import { useTeamSidebarLeads } from './use-team-sidebar-leads'
import { selectTeamSidebarRow } from './team-sidebar-follow'
import { useTeamSidebarAgent } from './use-team-sidebar-agent'
import { hostPaneKeyOf } from '@/components/team-panel/team-panel-lead-read'

const leadSelectionOf = teamSidebarLeadSelectionOf

/** A click on a lead's own row, which also brings the lead's tab forward (ORCA-1783). */
export const selectTeamSidebarLead = (row: TeamSidebarLeadRow): void =>
  selectTeamSidebarRow(leadSelectionOf(row), { showTab: true })

/** Opens a lead's team from a line that is not its row, such as Working now: the center stays. */
export const openTeamSidebarLead = (row: TeamSidebarLeadRow): void =>
  selectTeamSidebarRow(leadSelectionOf(row))

function LeadRow({
  row,
  openTeamStatus,
  openLeadName,
  countsQuestions,
  now,
  onSelect
}: {
  row: TeamSidebarLeadRow
  openTeamStatus: TeamStatus | null
  openLeadName: string | null
  /** False when another row already counts its project's owner questions. */
  countsQuestions: boolean
  now: number
  onSelect: (row: TeamSidebarLeadRow) => void
}): React.JSX.Element {
  const paneState = useAppStore((s) =>
    row.paneKey ? (s.agentStatusByPaneKey.get(row.paneKey)?.state ?? null) : null
  )
  const paneStateStartedAt = useAppStore((s) =>
    row.paneKey ? (s.agentStatusByPaneKey.get(row.paneKey)?.stateStartedAt ?? null) : null
  )
  const projectQuestions = useTeamSidebarProjectQuestions(row.projectName)
  const questions = countsQuestions ? projectQuestions : 0
  // Why the lead's own key: two leads of one project would open and close together (ORCA-1783).
  const { open, toggle } = useTeamSidebarTeamOpen(row.key, row.projectName, row.current)
  const agent = useTeamSidebarAgent()
  // Why the selection: a second lead's row is not the open project's, yet it is the one clicked.
  const highlighted = agent
    ? agent.kind === 'lead' &&
      row.paneKey !== null &&
      hostPaneKeyOf(agent.paneKey) === hostPaneKeyOf(row.paneKey)
    : row.current
  const cards = useTeamSidebarLeadMemberCards(row)
  // Why the members shown first: they update live, the host's count every 30 s (ORCA-1783).
  const team = teamSidebarLeadTeamShown(row.team, cards)
  const since = teamSidebarLeadActiveSince(row, paneStateStartedAt)
  const status = row.offline
    ? null
    : teamSidebarLeadStatus(row, paneState, row.current ? openTeamStatus : null)
  const leadName =
    teamSidebarLeadName(row, openLeadName) ?? translate('teamPanel.lead.badge', 'Lead')
  const note = [
    row.hostLabel,
    row.offline ? translate('teamSidebar.host.offline', 'Offline') : null
  ].filter((part): part is string => part !== null)
  return (
    <TeamSidebarTeamRow
      projectName={row.projectName}
      leadName={leadName}
      face={{ characterKey: null, name: leadName, status, dot: true }}
      state={row.offline ? null : teamSidebarOtherLeadState({ ...row, team }, paneState, status)}
      note={note.length > 0 ? note.join(' · ') : null}
      since={row.offline ? null : since}
      now={now}
      // Why none offline: the counts are the last read's, and the host may have moved on.
      counts={
        row.offline
          ? { working: 0, needsYou: 0 }
          : { working: team?.working ?? 0, needsYou: (team?.waiting ?? 0) + questions }
      }
      current={highlighted}
      open={open}
      onToggle={toggle}
      onSelect={() => onSelect(row)}
      selectData={{ 'data-team-sidebar-lead': row.key }}
      sceneKey={null}
    >
      <TeamSidebarLeadMembers lead={row} cards={cards} now={now} />
    </TeamSidebarTeamRow>
  )
}

/** Every project's lead, above everything else, as upstream lists its Bots first (ORCA-1652). */
export function TeamSidebarLeads({
  rows,
  openTeamStatus,
  openLeadName,
  now,
  onSelect,
  heading = true
}: {
  rows: readonly TeamSidebarLeadRow[]
  /** False when the Leads heading already sits above the open project's team (ORCA-1783). */
  heading?: boolean
  openTeamStatus: TeamStatus | null
  /** The open team's lead name, as its card shows it; null when no team is open. */
  openLeadName: string | null
  now: number
  onSelect: (row: TeamSidebarLeadRow) => void
}): React.JSX.Element | null {
  const goToLead = useGoToLeadShortcut()
  if (rows.length === 0) {
    return null
  }
  // Why: one owner question counts on one row, the project's team's or its first lead's (ORCA-1783).
  const questionRows = new Set(
    rows
      .filter((row) => !row.secondLead)
      .filter(
        (row, index, kept) => kept.findIndex((one) => one.projectName === row.projectName) === index
      )
  )
  return (
    <section data-team-sidebar-section="leads">
      {heading ? (
        <TeamSidebarSectionLabel
          title={translate('teamSidebar.leads.title', 'Leads')}
          count={rows.length}
          shortcuts={goToLead}
        />
      ) : null}
      <div className="flex flex-col px-1">
        {rows.map((row) => (
          <LeadRow
            key={row.key}
            row={row}
            openTeamStatus={openTeamStatus}
            openLeadName={openLeadName}
            countsQuestions={questionRows.has(row)}
            now={now}
            onSelect={onSelect}
          />
        ))}
      </div>
    </section>
  )
}

/** The Workspaces view's Leads block: the other projects' leads above the workspace list. */
export function WorkspacesLeads(): React.JSX.Element | null {
  const all = useTeamSidebarLeads()
  const now = useNow(30_000)
  const openTeamStatus = useSidebarTeamRosterStore((s) => s.model?.lead.status ?? null)
  const openLeadName = useSidebarTeamRosterStore((s) => s.model?.lead.name ?? null)
  // Why: the open project's lead already draws as its worktree's team row below (ORCA-1652).
  const listedLead = useSidebarTeamRosterStore((s) => s.model?.lead.paneKey ?? null)
  const rows = useMemo(() => workspacesLeadRows(all, listedLead), [all, listedLead])
  if (rows.length === 0) {
    return null
  }
  return (
    <div
      data-workspaces-leads=""
      className="shrink-0 border-b border-worktree-sidebar-border pb-1.5"
    >
      <TeamSidebarLeads
        rows={rows}
        openTeamStatus={openTeamStatus}
        openLeadName={openLeadName}
        now={now}
        onSelect={selectTeamSidebarLead}
      />
    </div>
  )
}

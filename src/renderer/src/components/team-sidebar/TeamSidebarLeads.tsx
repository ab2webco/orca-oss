import React, { useMemo } from 'react'
import { Crown } from 'lucide-react'
import { cn } from '@/lib/utils'
import { translate } from '@/i18n/i18n'
import { useAppStore } from '@/store'
import { TeamStatusMark } from '@/components/team-panel/TeamStatusMark'
import { teamAgeLabel, teamAgeText } from '@/components/team-panel/team-card-text'
import type { TeamStatus } from '../../../../shared/team-panel-model-types'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host'
import {
  teamSidebarLeadName,
  teamSidebarLeadStatus,
  workspacesLeadRows,
  type TeamSidebarLeadRow
} from './team-sidebar-leads'
import {
  ROW_BUTTON,
  ROW_CURRENT,
  useGoToLeadShortcut,
  TeamSidebarSectionLabel
} from './team-sidebar-sections'
import { useNow } from '@/components/dashboard/useNow'
import { useSidebarTeamRosterStore } from '@/components/sidebar/sidebar-team-roster'
import { useTeamSidebarLeads } from './use-team-sidebar-leads'
import { selectTeamSidebarRow } from './team-sidebar-follow'
import { teamsHomeTeamLine } from './teams-home-text'
import { teamsHomeWithOpenTeam } from './teams-home-model'

export const selectTeamSidebarLead = (row: TeamSidebarLeadRow): void =>
  selectTeamSidebarRow({ kind: 'lead', paneKey: row.paneKey ?? '', worktreeId: row.worktreeId })

function LeadRow({
  row,
  openTeamStatus,
  openLeadName,
  now,
  onSelect
}: {
  row: TeamSidebarLeadRow
  openTeamStatus: TeamStatus | null
  openLeadName: string | null
  now: number
  onSelect: (row: TeamSidebarLeadRow) => void
}): React.JSX.Element {
  const paneState = useAppStore((s) =>
    row.paneKey ? (s.agentStatusByPaneKey[row.paneKey]?.state ?? null) : null
  )
  const status = teamSidebarLeadStatus(row, paneState, row.current ? openTeamStatus : null)
  // Why the members: a lead row is its project's team, and its size says what it runs (ORCA-1783).
  const detail = [
    row.hostLabel,
    teamsHomeTeamLine(row),
    row.unproven ? translate('teamSidebar.leads.unproven', 'Not shown running') : null
  ].filter((part): part is string => part !== null)
  const ageLabel = row.since !== null ? teamAgeLabel(row.since, now) : undefined
  const button = (
    <button
      type="button"
      data-team-sidebar-lead={row.key}
      data-current={row.current ? 'true' : undefined}
      onClick={() => onSelect(row)}
      className={cn(ROW_BUTTON, 'flex flex-col py-0.5', row.current && ROW_CURRENT)}
    >
      <span className="flex h-6 w-full min-w-0 items-center gap-[7px] text-[12.5px]">
        <span className="grid w-3.5 shrink-0 place-items-center">
          {status ? <TeamStatusMark status={status} /> : null}
        </span>
        <Crown className="size-3 shrink-0 text-foreground" aria-hidden="true" />
        <span className="flex min-w-0 flex-1 items-center truncate">
          <b className="truncate font-medium text-foreground">{row.projectName}</b>
          {/* Why shrink-0: at 280 px the project name gives way first; the label read as 'Lea…'. */}
          <span
            data-team-sidebar-lead-role=""
            className="ml-1.5 max-w-[45%] shrink-0 truncate text-[11.5px] text-muted-foreground"
          >
            {teamSidebarLeadName(row, openLeadName) ?? translate('teamPanel.lead.badge', 'Lead')}
          </span>
        </span>
        <span
          data-team-sidebar-lead-age=""
          title={ageLabel}
          aria-label={ageLabel}
          className="shrink-0 text-[11px] tabular-nums text-muted-foreground"
        >
          {row.since !== null ? teamAgeText(row.since, now) : null}
        </span>
      </span>
      {detail.length > 0 ? (
        // Why two lines: at 280 px one line cut the waiting count, the part that asks for the person.
        <span className="-mt-1 line-clamp-2 break-words pl-[42px] text-[11.5px] leading-4 text-muted-foreground">
          {detail.join(', ')}
        </span>
      ) : null}
    </button>
  )
  return button
}

/** Every project's lead, above everything else, as upstream lists its Bots first (ORCA-1652). */
export function TeamSidebarLeads({
  rows: leadRows,
  openTeamStatus,
  openLeadName,
  openMembers = null,
  now,
  onSelect
}: {
  rows: readonly TeamSidebarLeadRow[]
  openTeamStatus: TeamStatus | null
  /** The open team's member cards, which count it live where its host's registry lags. */
  openMembers?: readonly { status: TeamStatus }[] | null
  /** The open team's lead name, as its card shows it; null when no team is open. */
  openLeadName: string | null
  now: number
  onSelect: (row: TeamSidebarLeadRow) => void
}): React.JSX.Element | null {
  const goToLead = useGoToLeadShortcut()
  const rows = useMemo(() => teamsHomeWithOpenTeam(leadRows, openMembers), [leadRows, openMembers])
  if (rows.length === 0) {
    return null
  }
  return (
    <section data-team-sidebar-section="leads">
      <TeamSidebarSectionLabel
        // Why "Other": the open project's lead is its workspace's own row in the list (ORCA-1783).
        title={translate('teamSidebar.leads.title', 'Other leads')}
        count={rows.length}
        shortcuts={goToLead}
      />
      <div className="flex flex-col px-1">
        {rows.map((row) => (
          <LeadRow
            key={row.key}
            row={row}
            openTeamStatus={openTeamStatus}
            openLeadName={openLeadName}
            now={now}
            onSelect={onSelect}
          />
        ))}
      </div>
    </section>
  )
}

/** The Workspaces view's Leads block: the other projects' leads above the workspace list. */
export function WorkspacesLeads({
  excludeKey = null
}: {
  /** The open project's lead on another host, which the row above already names. */
  excludeKey?: string | null
}): React.JSX.Element | null {
  const all = useTeamSidebarLeads()
  const now = useNow(30_000)
  const openTeamStatus = useSidebarTeamRosterStore((s) => s.model?.lead.status ?? null)
  const openLeadName = useSidebarTeamRosterStore((s) => s.model?.lead.name ?? null)
  // Why: the open project's lead already draws as its worktree's team row below (ORCA-1652).
  const listedPaneKey = useSidebarTeamRosterStore((s) => s.model?.lead.paneKey ?? null)
  const listedWorktreeId = useSidebarTeamRosterStore((s) => s.model?.lead.worktreeId ?? null)
  const hostId = useAppStore((s) => s.activeWorkspaceExecutionHostId ?? LOCAL_EXECUTION_HOST_ID)
  const rows = useMemo(
    () =>
      workspacesLeadRows(
        all,
        listedPaneKey === null
          ? null
          : { paneKey: listedPaneKey, worktreeId: listedWorktreeId, hostId }
      ).filter((row) => row.key !== excludeKey),
    [all, excludeKey, hostId, listedPaneKey, listedWorktreeId]
  )
  if (rows.length === 0) {
    return null
  }
  return (
    <div data-workspaces-leads="" className="shrink-0 pb-1">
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

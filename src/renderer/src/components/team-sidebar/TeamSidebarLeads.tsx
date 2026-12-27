import React, { useMemo } from 'react'
import { cn } from '@/lib/utils'
import { translate } from '@/i18n/i18n'
import { useAppStore } from '@/store'
import { TeamStatusMark } from '@/components/team-panel/TeamStatusMark'
import { teamAgeLabel, teamAgeText } from '@/components/team-panel/team-card-text'
import type { TeamStatus } from '../../../../shared/team-panel-model-types'
import {
  teamSidebarLeadActiveSince,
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
    row.paneKey ? (s.agentStatusByPaneKey.get(row.paneKey)?.state ?? null) : null
  )
  const paneStateStartedAt = useAppStore((s) =>
    row.paneKey ? (s.agentStatusByPaneKey.get(row.paneKey)?.stateStartedAt ?? null) : null
  )
  const since = teamSidebarLeadActiveSince(row, paneStateStartedAt)
  const status = teamSidebarLeadStatus(row, paneState, row.current ? openTeamStatus : null)
  const detail = [
    row.hostLabel,
    row.unproven ? translate('teamSidebar.leads.unproven', 'Not shown running') : null
  ].filter((part): part is string => part !== null)
  const ageLabel = since !== null ? teamAgeLabel(since, now) : undefined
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
        <span className="flex min-w-0 flex-1 items-center truncate">
          <b className="truncate font-medium text-foreground">{row.projectName}</b>
          <span className="ml-1.5 truncate text-[11.5px] text-muted-foreground">
            {teamSidebarLeadName(row, openLeadName) ?? translate('teamPanel.lead.badge', 'Lead')}
          </span>
        </span>
        <span
          title={ageLabel}
          aria-label={ageLabel}
          className="shrink-0 text-[11px] tabular-nums text-muted-foreground"
        >
          {since !== null ? teamAgeText(since, now) : null}
        </span>
      </span>
      {detail.length > 0 ? (
        <span className="-mt-1 truncate pl-[21px] text-[11.5px] leading-4 text-muted-foreground">
          {detail.join(' · ')}
        </span>
      ) : null}
    </button>
  )
  return button
}

/** Every project's lead, above everything else, as upstream lists its Bots first (ORCA-1652). */
export function TeamSidebarLeads({
  rows,
  openTeamStatus,
  openLeadName,
  now,
  onSelect
}: {
  rows: readonly TeamSidebarLeadRow[]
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
  return (
    <section data-team-sidebar-section="leads">
      <TeamSidebarSectionLabel
        title={translate('teamSidebar.leads.title', 'Leads')}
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

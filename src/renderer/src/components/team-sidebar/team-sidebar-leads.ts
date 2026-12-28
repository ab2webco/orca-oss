import type { AgentStatusState } from '../../../../shared/agent-status-types'
import { hostPaneKeyOf } from '@/components/team-panel/team-panel-lead-read'
import type { TeamStatus } from '../../../../shared/team-panel-model-types'
import type { GameLeadTeamCount } from '../../../../shared/orchestrator-game-lead-teams'
import {
  LOCAL_EXECUTION_HOST_ID,
  parseExecutionHostId,
  type ExecutionHostId
} from '../../../../shared/execution-host'
import type { TeamSidebarSelection } from './team-sidebar-model'

/** One lead as `game.leads` lists it; a field an older host leaves out stays absent. */
export type TeamSidebarLeadListing = {
  handle: string
  project?: string
  label?: string
  since?: string
  paneKey?: string
  worktreeId?: string
  unproven?: true
}

export type TeamSidebarLeadHost = {
  hostId: string
  hostLabel: string
  local: boolean
  leads: readonly TeamSidebarLeadListing[]
  /** `game.leadTeams`; absent or null from a host older than it. */
  teams?: readonly GameLeadTeamCount[] | null
  /** The last read of this host's leads failed; its rows are the read before (ORCA-1783). */
  offline?: boolean
}

export type TeamSidebarLeadTeam = Pick<
  GameLeadTeamCount,
  'members' | 'working' | 'waiting' | 'stateSince'
>

export type TeamSidebarLeadRow = {
  key: string
  hostId: string
  handle: string
  paneKey: string | null
  worktreeId: string | null
  /** Null when the lead has no name yet. */
  label: string | null
  projectName: string
  /** Null on this computer. */
  hostLabel: string | null
  /** Milliseconds; null when the host did not say when the lead started. */
  since: number | null
  unproven: boolean
  /** The lead of the project open now. */
  current: boolean
  /** Its members as its host counts them; null when the host does not count them (ORCA-1757). */
  team: TeamSidebarLeadTeam | null
  /** Its host did not answer the last read, so its state is unknown (ORCA-1783). */
  offline: boolean
  /**
   * Another lead of the open project than the one its team draws: it keeps its own name, status, open
   * state and highlight, and the team's row counts the project's questions (ORCA-1783).
   */
  secondLead?: true
}

/**
 * The lead registries to read, once each and sorted: an SSH host's leads register in this computer's,
 * so reading it per SSH host listed this computer's lead again under that host's name (ORCA-1746).
 */
export function teamSidebarLeadSources(hostIds: readonly ExecutionHostId[]): ExecutionHostId[] {
  const sources = hostIds.map((hostId) =>
    parseExecutionHostId(hostId)?.kind === 'runtime' ? hostId : LOCAL_EXECUTION_HOST_ID
  )
  return [...new Set(sources)].sort()
}

/** Every host's leads, one row each: the open project's first, then by project name (ORCA-1652). */
export function teamSidebarLeads(
  hosts: readonly TeamSidebarLeadHost[],
  projectOfWorktree: (worktreeId: string) => string | null,
  openProjectName: string | null
): TeamSidebarLeadRow[] {
  const rows = hosts.flatMap((host) =>
    host.leads.map((lead): TeamSidebarLeadRow => {
      const projectName =
        (lead.worktreeId ? projectOfWorktree(lead.worktreeId) : null) ?? lead.project ?? lead.handle
      const since = lead.since ? Date.parse(lead.since) : Number.NaN
      const team = host.teams?.find((one) => one.handle === lead.handle) ?? null
      return {
        key: `${host.hostId}:${lead.handle}`,
        hostId: host.hostId,
        handle: lead.handle,
        paneKey: lead.paneKey ?? null,
        worktreeId: lead.worktreeId ?? null,
        label: lead.label?.trim() || null,
        projectName,
        hostLabel: host.local ? null : host.hostLabel,
        since: Number.isFinite(since) ? since : null,
        unproven: lead.unproven === true,
        current: openProjectName !== null && projectName === openProjectName,
        team: team
          ? {
              members: team.members,
              working: team.working,
              waiting: team.waiting,
              ...(team.stateSince !== undefined ? { stateSince: team.stateSince } : {})
            }
          : null,
        offline: host.offline === true
      }
    })
  )
  return rows.sort(
    (a, b) => Number(b.current) - Number(a.current) || a.projectName.localeCompare(b.projectName)
  )
}

/**
 * A lead's name: the open project's lead reads as its card does (the project's lead name), others by
 * their registration, so one lead never carries two names on screen (ORCA-1652). Null: no name yet.
 */
export function teamSidebarLeadName(
  row: Pick<TeamSidebarLeadRow, 'current' | 'label'>,
  openLeadName: string | null
): string | null {
  return (row.current ? openLeadName : null) ?? row.label
}

/**
 * When a lead last changed state, as the open project's row says it: its pane's state start seen
 * here, else its host's; never its start, which read "35 min" for a lead busy each minute (ORCA-1783).
 */
export function teamSidebarLeadActiveSince(
  row: Pick<TeamSidebarLeadRow, 'team'>,
  paneStateStartedAt: number | null
): number | null {
  return paneStateStartedAt ?? row.team?.stateSince ?? null
}

/** A lead's mark: the open team's own status, else its pane's agent state; null when neither was read. */
export function teamSidebarLeadStatus(
  row: Pick<TeamSidebarLeadRow, 'unproven'>,
  paneState: AgentStatusState | null,
  openTeamStatus: TeamStatus | null
): TeamStatus | null {
  if (row.unproven) {
    return 'risk'
  }
  if (openTeamStatus) {
    return openTeamStatus
  }
  switch (paneState) {
    case 'working':
      return 'working'
    case 'blocked':
    case 'waiting':
      return 'attention'
    case 'done':
      return 'idle'
    case null:
      return null
  }
}

/** The open project's other leads, as rows of their own: not the open team's (ORCA-1783). */
function withSecondLeads(
  rows: readonly TeamSidebarLeadRow[],
  drawn: TeamSidebarLeadRow | undefined
): TeamSidebarLeadRow[] {
  return rows.map((row) =>
    row.current && row !== drawn ? { ...row, current: false, secondLead: true } : row
  )
}

/**
 * The leads the Team list draws as rows: with the open project's team read, every lead but the one
 * its team block draws, so a second lead of the project on another host stays listed; before that
 * read every one, the open project's first, so its lead is the same team row from the start (ORCA-1783).
 * `teamLeadPaneKey`: the read team's lead pane, null before the read.
 */
export function teamSidebarLeadRowsListed(
  rows: readonly TeamSidebarLeadRow[],
  teamLeadPaneKey: string | null
): TeamSidebarLeadRow[] {
  const current = rows.filter((row) => row.current)
  if (teamLeadPaneKey === null) {
    return withSecondLeads([...current, ...rows.filter((row) => !row.current)], current[0])
  }
  const drawn = teamSidebarDrawnLead(rows, teamLeadPaneKey)
  return withSecondLeads(
    rows.filter((row) => row !== drawn),
    drawn
  )
}

/**
 * The row of the lead the open team's block draws: the one its pane key names, else the project's
 * only lead. With two and no match, none: hiding either could hide the one not drawn (ORCA-1783).
 */
export function teamSidebarDrawnLead(
  rows: readonly TeamSidebarLeadRow[],
  teamLeadPaneKey: string | null
): TeamSidebarLeadRow | undefined {
  if (teamLeadPaneKey === null) {
    return undefined
  }
  const current = rows.filter((row) => row.current)
  const key = hostPaneKeyOf(teamLeadPaneKey)
  const matched = current.find((row) => row.paneKey !== null && hostPaneKeyOf(row.paneKey) === key)
  // Why a fallback: a row whose pane key this window cannot match is still the one the block draws.
  return matched ?? (current.length === 1 ? current[0] : undefined)
}

/** The open project's lead, on this computer or a paired host; null when no host runs one. */
export function teamSidebarProjectLead(
  rows: readonly TeamSidebarLeadRow[]
): TeamSidebarLeadRow | null {
  return rows.find((row) => row.current) ?? null
}

/** The Workspaces Leads block's rows: every lead but the one the workspace list draws as a team row. */
export function workspacesLeadRows(
  rows: readonly TeamSidebarLeadRow[],
  listedLeadPaneKey: string | null
): TeamSidebarLeadRow[] {
  if (listedLeadPaneKey === null) {
    return [...rows]
  }
  // Why the host's spelling: a web client's pane key names the same lead another way (ORCA-1783).
  const key = hostPaneKeyOf(listedLeadPaneKey)
  const drawn = rows.find((row) => row.paneKey !== null && hostPaneKeyOf(row.paneKey) === key)
  return withSecondLeads(
    rows.filter((row) => row !== drawn),
    drawn
  )
}

/** A lead row's selection: a paired host's lead keeps its host, so its worktree opens there (ORCA-1783). */
export function teamSidebarLeadSelectionOf(row: TeamSidebarLeadRow): TeamSidebarSelection {
  return {
    kind: 'lead',
    paneKey: row.paneKey ?? '',
    worktreeId: row.worktreeId,
    ...(row.hostId === LOCAL_EXECUTION_HOST_ID
      ? {}
      : { executionHostId: row.hostId as ExecutionHostId }),
    ...(row.label ? { name: row.label } : {})
  }
}

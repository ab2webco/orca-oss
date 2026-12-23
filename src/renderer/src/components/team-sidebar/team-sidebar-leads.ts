import type { AgentStatusState } from '../../../../shared/agent-status-types'
import type { TeamStatus } from '../../../../shared/team-panel-model-types'
import type { GameLeadTeamCount } from '../../../../shared/orchestrator-game-lead-teams'
import {
  LOCAL_EXECUTION_HOST_ID,
  parseExecutionHostId,
  type ExecutionHostId
} from '../../../../shared/execution-host'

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
}

export type TeamSidebarLeadTeam = Pick<GameLeadTeamCount, 'members' | 'working' | 'waiting'>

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
        team: team ? { members: team.members, working: team.working, waiting: team.waiting } : null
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

/** The Workspaces Leads block's rows: every lead but the one the workspace list draws as a team row. */
export function workspacesLeadRows(
  rows: readonly TeamSidebarLeadRow[],
  listed: { paneKey: string; worktreeId: string | null; hostId: string } | null
): TeamSidebarLeadRow[] {
  if (!listed) {
    return [...rows]
  }
  // Why the workspace too: a lead registered by its terminal carries no paneKey (ORCA-1783).
  const isListed = (row: TeamSidebarLeadRow): boolean =>
    row.paneKey === listed.paneKey ||
    (row.paneKey === null &&
      listed.worktreeId !== null &&
      row.hostId === listed.hostId &&
      row.worktreeId === listed.worktreeId)
  return rows.filter((row) => !isListed(row))
}

/** Whether the one list draws this lead's workspace, read from the registry its lead registers in. */
export function isLeadWorkspaceListed(
  row: Pick<TeamSidebarLeadRow, 'worktreeId' | 'hostId'>,
  listed: ReadonlyMap<string, ReadonlySet<string>> | null
): boolean {
  return row.worktreeId !== null && listed?.get(row.worktreeId)?.has(row.hostId) === true
}

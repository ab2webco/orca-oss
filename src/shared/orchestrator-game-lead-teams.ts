import type { AgentStatusState } from './agent-status-types'

/** One live lead's team as `game.leadTeams` counts it: the members its pane launched (ORCA-1757). */
export type GameLeadTeamCount = {
  handle: string
  paneKey: string
  members: number
  working: number
  /** Blocked or waiting on the person. */
  waiting: number
  /** When the lead's own pane last changed state, ms on its host's clock; absent from an older host. */
  stateSince?: number
}

export type GameLeadTeamsResult = { teams: GameLeadTeamCount[] }

type AgentRow = {
  paneKey: string
  parentPaneKey: string | null
  state: AgentStatusState
  stateStartedAt?: number
}
type WorkspaceRows = {
  worktreeId: string
  workspaceKind?: 'git' | 'folder-workspace'
  agents: readonly AgentRow[]
}

/**
 * Counts as game.state lists members: rows the lead's pane launched in another worktree, and in a
 * folder its own, so the lead's in-process subagents in its own worktree never count as members.
 */
export function gameLeadTeamCountsOf(
  leads: readonly { handle: string; paneKey?: string }[],
  workspaces: readonly WorkspaceRows[]
): GameLeadTeamCount[] {
  return leads.flatMap((lead) => {
    const { paneKey } = lead
    if (!paneKey) {
      return []
    }
    const home = workspaces.find((one) => one.agents.some((row) => row.paneKey === paneKey))
    const stateSince = home?.agents.find((row) => row.paneKey === paneKey)?.stateStartedAt
    const rows = workspaces.flatMap((one) =>
      one === home && one.workspaceKind !== 'folder-workspace'
        ? []
        : one.agents.filter((row) => row.parentPaneKey === paneKey && row.paneKey !== paneKey)
    )
    return [
      {
        handle: lead.handle,
        paneKey,
        members: rows.length,
        working: rows.filter((row) => row.state === 'working').length,
        waiting: rows.filter((row) => row.state === 'blocked' || row.state === 'waiting').length,
        ...(isTime(stateSince) ? { stateSince } : {})
      }
    ]
  })
}

const isTime = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value) && value > 0

const countOf = (value: unknown): number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : 0

/** Parses a host's answer; a paired host may run another build, so anything malformed drops. */
export function parseGameLeadTeams(value: unknown): GameLeadTeamCount[] {
  const teams = (value as { teams?: unknown } | null)?.teams
  if (!Array.isArray(teams)) {
    return []
  }
  return teams.flatMap((raw: unknown) => {
    const one = raw as Record<string, unknown> | null
    if (!one || typeof one.handle !== 'string' || typeof one.paneKey !== 'string') {
      return []
    }
    return [
      {
        handle: one.handle,
        paneKey: one.paneKey,
        members: countOf(one.members),
        working: countOf(one.working),
        waiting: countOf(one.waiting),
        ...(isTime(one.stateSince) ? { stateSince: one.stateSince } : {})
      }
    ]
  })
}

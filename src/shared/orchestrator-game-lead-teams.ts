import type { AgentStatusState } from './agent-status-types'
import { isUnconfirmedRestoredRow } from './orchestrator-game-restored-row'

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
  restoredUnconfirmed?: boolean
  noLiveTerminal?: true
}
type WorkspaceRows = {
  worktreeId: string
  agents: readonly AgentRow[]
}

/**
 * Counts as game.state lists members: every row the lead's pane dispatched, in its own worktree
 * too, where a member without one of its own runs (ORCA-1783). Subagents ride on the lead's row.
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
      one.agents.filter((row) => row.parentPaneKey === paneKey && row.paneKey !== paneKey)
    )
    return [
      {
        handle: lead.handle,
        paneKey,
        members: rows.length,
        // Why the row's own rule: a restored row its member's row reads idle counts as neither.
        working: rows.filter((row) => row.state === 'working' && !isUnconfirmedRestoredRow(row))
          .length,
        waiting: rows.filter(
          (row) =>
            (row.state === 'blocked' || row.state === 'waiting') && !isUnconfirmedRestoredRow(row)
        ).length,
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

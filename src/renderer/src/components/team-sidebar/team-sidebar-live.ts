import { resolveAgentStatusWorktreeId } from '@/lib/agent-status-worktree-attribution'
import { hostPaneKeyOf } from '@/components/team-panel/team-panel-lead-read'
import {
  isFreshNonDoneAgentStatus,
  type AgentStatusEntry
} from '../../../../shared/agent-status-types'
import type { TeamSidebarLeadRow } from './team-sidebar-leads'

export type TeamSidebarLiveCount = { working: number; waiting: number }

/** Live agents this window can see (local, SSH and mirrored paired hosts), counted two ways. */
export type TeamSidebarLive = {
  byWorktree: ReadonlyMap<string, TeamSidebarLiveCount>
  /** Members seen here, by their lead's pane key as its host writes it. */
  membersByLeadPane: ReadonlyMap<string, TeamSidebarLiveCount>
}

const add = (map: Map<string, TeamSidebarLiveCount>, key: string, working: boolean): void => {
  const count = map.get(key) ?? { working: 0, waiting: 0 }
  map.set(
    key,
    working ? { ...count, working: count.working + 1 } : { ...count, waiting: count.waiting + 1 }
  )
}

/**
 * Counts by the status rows, not the tabs: a row carries its worktree even before (or without) a tab
 * here, as an SSH host's replayed agent or a CLI-launched worker does (ORCA-1757).
 */
export function teamSidebarLiveOf(
  entries: Iterable<AgentStatusEntry>,
  tabsByWorktree: Readonly<Record<string, readonly { id: string }[]>>,
  now: number
): TeamSidebarLive {
  const worktreeIdByTabId = new Map<string, string>()
  for (const [worktreeId, tabs] of Object.entries(tabsByWorktree)) {
    for (const tab of tabs) {
      worktreeIdByTabId.set(tab.id, worktreeId)
    }
  }
  const byWorktree = new Map<string, TeamSidebarLiveCount>()
  const membersByLeadPane = new Map<string, TeamSidebarLiveCount>()
  for (const entry of entries) {
    if (!isFreshNonDoneAgentStatus(entry, now)) {
      continue
    }
    const working = entry.state === 'working'
    const worktreeId = resolveAgentStatusWorktreeId(entry, worktreeIdByTabId)
    if (worktreeId) {
      add(byWorktree, worktreeId, working)
    }
    const parent = entry.orchestration?.parentPaneKey
    if (parent) {
      add(membersByLeadPane, hostPaneKeyOf(parent), working)
    }
  }
  return { byWorktree, membersByLeadPane }
}

/**
 * A project's live counts: its workspaces' agents, plus the members its leads' hosts count that no
 * row here shows (another host's member this window does not mirror). Waiting ones need the person.
 */
export function teamSidebarProjectLive(
  worktreeIds: readonly string[],
  leads: readonly Pick<TeamSidebarLeadRow, 'paneKey' | 'team'>[],
  live: TeamSidebarLive
): TeamSidebarLiveCount & { unseen: TeamSidebarLiveCount } {
  let working = 0
  let waiting = 0
  for (const id of worktreeIds) {
    const count = live.byWorktree.get(id)
    working += count?.working ?? 0
    waiting += count?.waiting ?? 0
  }
  const unseen = { working: 0, waiting: 0 }
  for (const lead of leads) {
    if (!lead.team || !lead.paneKey) {
      continue
    }
    const seen = live.membersByLeadPane.get(hostPaneKeyOf(lead.paneKey))
    unseen.working += Math.max(0, lead.team.working - (seen?.working ?? 0))
    unseen.waiting += Math.max(0, lead.team.waiting - (seen?.waiting ?? 0))
  }
  return { working: working + unseen.working, waiting: waiting + unseen.waiting, unseen }
}

export type TeamSidebarLeadMember = {
  worktreeId: string
  paneKey: string
  state: AgentStatusEntry['state']
  name: string
  since: number
}

/**
 * Another lead's members this window sees: the agents whose orchestration parent is the lead's
 * pane, as its host writes it. Each is one JSON line, so a store selector stays equal while
 * nothing changed (ORCA-1783).
 */
export function teamSidebarLeadMemberLines(
  entries: Iterable<AgentStatusEntry>,
  tabsByWorktree: Readonly<Record<string, readonly { id: string }[]>>,
  leadPaneKey: string
): string[] {
  const lead = hostPaneKeyOf(leadPaneKey)
  const worktreeIdByTabId = new Map<string, string>()
  for (const [worktreeId, tabs] of Object.entries(tabsByWorktree)) {
    for (const tab of tabs) {
      worktreeIdByTabId.set(tab.id, worktreeId)
    }
  }
  const lines: string[] = []
  for (const entry of entries) {
    const parent = entry.orchestration?.parentPaneKey
    if (!parent || hostPaneKeyOf(parent) !== lead || hostPaneKeyOf(entry.paneKey) === lead) {
      continue
    }
    const worktreeId = resolveAgentStatusWorktreeId(entry, worktreeIdByTabId)
    if (!worktreeId) {
      continue
    }
    const name =
      entry.orchestration?.displayName ?? entry.orchestration?.taskTitle ?? entry.prompt.trim()
    const member: TeamSidebarLeadMember = {
      worktreeId,
      paneKey: entry.paneKey,
      state: entry.state,
      name: name || entry.paneKey,
      since: entry.stateStartedAt
    }
    lines.push(JSON.stringify(member))
  }
  return lines.sort()
}

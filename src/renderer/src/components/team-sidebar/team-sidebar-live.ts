import { resolveAgentStatusWorktreeId } from '@/lib/agent-status-worktree-attribution'
import { hostPaneKeyOf } from '@/components/team-panel/team-panel-lead-read'
import { isExplicitAgentStatusFresh } from '@/lib/pane-agent-evidence'
import {
  AGENT_STATUS_STALE_AFTER_MS,
  type AgentStatusEntry
} from '../../../../shared/agent-status-types'
import type { TeamSidebarLeadRow } from './team-sidebar-leads'
import {
  teamSidebarLeadMemberCardOf,
  teamSidebarLeadTeamCountsOf,
  type TeamSidebarSeenMembers
} from './team-sidebar-lead-member-card'

export type TeamSidebarLiveCount = { working: number; waiting: number }

/** Live agents this window can see (local, SSH and mirrored paired hosts), counted two ways. */
export type TeamSidebarLive = {
  byWorktree: ReadonlyMap<string, TeamSidebarLiveCount>
  /** Members shown here, by their lead's pane key as its host writes it. */
  membersByLeadPane: ReadonlyMap<string, TeamSidebarSeenMembers>
  /** Members of an offline host's lead, by pane key as `hostPaneKeyOf` reads it: they count nowhere. */
  offlineMembers: ReadonlySet<string>
}

const NO_MEMBERS: TeamSidebarSeenMembers = { members: 0, working: 0, waiting: 0 }

/**
 * Counts by the status rows, not the tabs: a row carries its worktree even before (or without) a tab
 * here, as an SSH host's replayed agent or a CLI-launched worker does (ORCA-1757). Each row counts
 * by its row's own rule: a workspace agent row silent past AGENT_STATUS_STALE_AFTER_MS reads idle, so
 * it counts neither working nor waiting; a member's card has no such decay (ORCA-1783).
 * `offlineLeads`: the pane keys (`hostPaneKeyOf`) of leads whose host did not answer the last read.
 */
export function teamSidebarLiveOf(
  entries: Iterable<AgentStatusEntry>,
  tabsByWorktree: Readonly<Record<string, readonly { id: string }[]>>,
  offlineLeads: ReadonlySet<string> = new Set(),
  now = Date.now()
): TeamSidebarLive {
  const worktreeIdByTabId = new Map<string, string>()
  for (const [worktreeId, tabs] of Object.entries(tabsByWorktree)) {
    for (const tab of tabs) {
      worktreeIdByTabId.set(tab.id, worktreeId)
    }
  }
  const byWorktree = new Map<string, TeamSidebarLiveCount>()
  const membersByLeadPane = new Map<string, TeamSidebarSeenMembers>()
  const offlineMembers = new Set<string>()
  for (const entry of entries) {
    // Why a worktree first: a member's row is drawn only with one, so it is seen only with one.
    const worktreeId = resolveAgentStatusWorktreeId(entry, worktreeIdByTabId)
    if (!worktreeId) {
      continue
    }
    const card = teamSidebarLeadMemberCardOf(entry, worktreeId, false)
    const parent = entry.orchestration?.parentPaneKey
    const lead = parent ? hostPaneKeyOf(parent) : null
    const member = lead !== null && lead !== hostPaneKeyOf(entry.paneKey)
    // Why: its row reads unreachable with its lead's host, so it is not working here (ORCA-1783).
    if (member && offlineLeads.has(lead)) {
      offlineMembers.add(hostPaneKeyOf(entry.paneKey))
      continue
    }
    // Why: a member's restored prompt is not seen here; its lead's host count says if it still waits.
    if (member && card.restoredPrompt) {
      const seen = membersByLeadPane.get(lead) ?? NO_MEMBERS
      membersByLeadPane.set(lead, { ...seen, restored: (seen.restored ?? 0) + 1 })
      continue
    }
    // Why: no host count stands for another agent's restored row, and this window cannot see its
    // process; the worktree card and tab marks skip it too until a live hook confirms it (ORCA-1783).
    if (!member && entry.restoredUnconfirmed === true) {
      continue
    }
    // Why members exempt: a member's card has no decay, so its count follows its card, as its lead's badge does.
    const fresh = member || isExplicitAgentStatusFresh(entry, now, AGENT_STATUS_STALE_AFTER_MS)
    const working = fresh && card.status === 'working' ? 1 : 0
    const waiting = fresh && card.needsYou ? 1 : 0
    if (working + waiting > 0) {
      const count = byWorktree.get(worktreeId) ?? { working: 0, waiting: 0 }
      byWorktree.set(worktreeId, {
        working: count.working + working,
        waiting: count.waiting + waiting
      })
    }
    if (member) {
      const seen = membersByLeadPane.get(lead) ?? NO_MEMBERS
      membersByLeadPane.set(lead, {
        ...seen,
        members: seen.members + 1,
        working: seen.working + working,
        waiting: seen.waiting + waiting
      })
    }
  }
  return { byWorktree, membersByLeadPane, offlineMembers }
}

/**
 * The members a lead's row counts that no row here shows, from the count its badge reads. None for
 * an offline host's lead: its last read is not live, as its row's zeroed counts say (ORCA-1783).
 */
export function teamSidebarLeadUnseen(
  lead: Pick<TeamSidebarLeadRow, 'paneKey' | 'team' | 'offline'>,
  live: TeamSidebarLive
): TeamSidebarLiveCount {
  if (!lead.paneKey || lead.offline) {
    return { working: 0, waiting: 0 }
  }
  const seen = live.membersByLeadPane.get(hostPaneKeyOf(lead.paneKey)) ?? NO_MEMBERS
  if (!lead.team) {
    // Why: before its host answers, a restored prompt counts as its row reads it.
    return { working: 0, waiting: seen.restored ?? 0 }
  }
  const shown = teamSidebarLeadTeamCountsOf(lead.team, seen)
  return {
    working: (shown?.working ?? 0) - seen.working,
    waiting: (shown?.waiting ?? 0) - seen.waiting
  }
}

/**
 * A project's live counts: its workspaces' agents, plus the members its leads' hosts count that no
 * row here shows (another host's member this window does not mirror). Waiting ones need the person.
 */
export function teamSidebarProjectLive(
  worktreeIds: readonly string[],
  leads: readonly Pick<TeamSidebarLeadRow, 'paneKey' | 'team' | 'offline'>[],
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
    const one = teamSidebarLeadUnseen(lead, live)
    unseen.working += one.working
    unseen.waiting += one.waiting
  }
  return { working: working + unseen.working, waiting: waiting + unseen.waiting, unseen }
}

/**
 * Another lead's members this window sees, as the open team's cards: the agents whose orchestration
 * parent is the lead's pane, as its host writes it. Each is one JSON line, so a store selector stays
 * equal while nothing changed (ORCA-1783).
 */
export function teamSidebarLeadMemberLines(
  entries: Iterable<AgentStatusEntry>,
  tabsByWorktree: Readonly<Record<string, readonly { id: string }[]>>,
  leadPaneKey: string,
  offline = false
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
    lines.push(JSON.stringify(teamSidebarLeadMemberCardOf(entry, worktreeId, offline)))
  }
  return lines.sort()
}

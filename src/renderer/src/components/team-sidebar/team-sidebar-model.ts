import { teamHostText } from '@/components/team-panel/team-card-text'
import {
  gameOwnerQuestionTickets,
  type GameOwnerQuestion
} from '../../../../shared/orchestrator-game-owner-questions'
import type { ActiveRightSidebarTab } from '../../../../shared/ui-chrome-types'
import type {
  TeamLeadCard,
  TeamMemberCard,
  TeamSessionRef
} from '../../../../shared/team-panel-model-types'
import { teamLeadToneOfCondition } from '../../../../shared/team-panel-member-cards'
import { toRuntimeExecutionHostId, type ExecutionHostId } from '../../../../shared/execution-host'

export type TeamSidebarHostGroup = {
  key: string
  label: string
  /** False only for a remote host the lead cannot reach. */
  reachable: boolean
  members: TeamMemberCard[]
}

/** Members grouped by the machine they run on: this machine first, then remote hosts by name. */
export function teamSidebarHostGroups(
  members: readonly TeamMemberCard[],
  localHostName: string | null
): TeamSidebarHostGroup[] {
  const groups = new Map<string, TeamSidebarHostGroup>()
  for (const card of members) {
    const { host } = card
    const key = host.kind === 'local' ? 'local' : `remote:${host.environmentId ?? host.name}`
    let group = groups.get(key)
    if (!group) {
      group = {
        key,
        label: teamHostText(host, localHostName),
        reachable: host.kind === 'local' || host.reachable,
        members: []
      }
      groups.set(key, group)
    }
    group.members.push(card)
  }
  return [...groups.values()].sort((a, b) =>
    a.key === 'local' ? -1 : b.key === 'local' ? 1 : a.label.localeCompare(b.label)
  )
}

export function teamSidebarOpenQuestions(
  questions: readonly GameOwnerQuestion[]
): GameOwnerQuestion[] {
  return questions.filter((one) => !one.answer && !one.withdrawn)
}

/**
 * The open questions no member already counts: a member whose ticket a question names waits on it
 * in the Inbox, and needs the person once for it, so the team's badge counts it once (ORCA-1783).
 */
export function teamSidebarQuestionsBeyondMembers(
  questions: readonly GameOwnerQuestion[],
  members: readonly Pick<TeamMemberCard, 'ask' | 'ticket'>[]
): GameOwnerQuestion[] {
  const carried = new Set(
    members.flatMap((card) =>
      card.ask?.kind === 'inbox' && card.ticket ? [card.ticket.identifier.toUpperCase()] : []
    )
  )
  return questions.filter(
    (one) => !gameOwnerQuestionTickets(one).some((ticket) => carried.has(ticket.toUpperCase()))
  )
}

export type TeamSidebarProjectRepo = {
  id: string
  displayName: string
  hostId: string
  hostLabel: string
  /** This computer; its workspaces open first. */
  local: boolean
  /** False for this computer's copy of a record its host no longer lists (ORCA-1808). */
  linked?: boolean
}

export type TeamSidebarProject = {
  /** The project's name: the same repo on several hosts folds into one row (ORCA-1652). */
  key: string
  /** The repo a click opens: the one holding latestWorktreeId, else this computer's. */
  repoId: string
  repoIds: string[]
  /** This computer's repo of the project; null when it is not set up here (ORCA-1808). */
  localRepoId: string | null
  name: string
  workspaceCount: number
  /** The workspace a click opens; null when the project has none loaded. */
  latestWorktreeId: string | null
  /** One label per host with its workspace count, this computer first (ORCA-1757: always, for the row's host line). */
  hosts: { hostId: string; label: string; count: number }[]
  /** Every workspace of the project with its host, for its live agents and the host a tab opens on. */
  worktrees: { id: string; hostId: string }[]
  /** Its newest workspace's last activity; 0 when it has none. */
  lastActivityAt: number
}

type Workspace = { id: string; lastActivityAt: number }

function newestOf(worktrees: readonly Workspace[]): Workspace | null {
  let latest: Workspace | null = null
  for (const one of worktrees) {
    if (!latest || one.lastActivityAt > latest.lastActivityAt) {
      latest = one
    }
  }
  return latest
}

function projectOf(
  name: string,
  repos: readonly TeamSidebarProjectRepo[],
  worktreesByRepo: Readonly<Record<string, readonly Workspace[]>>
): TeamSidebarProject {
  const pick = (candidates: readonly TeamSidebarProjectRepo[]) => {
    let best: { repoId: string; worktree: Workspace } | null = null
    for (const repo of candidates) {
      const latest = newestOf(worktreesByRepo[repo.id] ?? [])
      if (latest && (!best || latest.lastActivityAt > best.worktree.lastActivityAt)) {
        best = { repoId: repo.id, worktree: latest }
      }
    }
    return best
  }
  const opened = pick(repos.filter((repo) => repo.local)) ?? pick(repos)
  const counted = repos.map((repo) => ({
    repo,
    count: (worktreesByRepo[repo.id] ?? []).length
  }))
  const byHost = new Map<
    string,
    { hostId: string; label: string; count: number; local: boolean; linked: boolean }
  >()
  for (const { repo, count } of counted) {
    const host = byHost.get(repo.hostId)
    const linked = repo.linked !== false
    if (host) {
      host.count += count
      // Why: the host lists the project through another record, so it reads linked.
      if (linked && !host.linked) {
        host.label = repo.hostLabel
        host.linked = true
      }
    } else {
      byHost.set(repo.hostId, {
        hostId: repo.hostId,
        label: repo.hostLabel,
        count,
        local: repo.local,
        linked
      })
    }
  }
  const hosts = [...byHost.values()]
    .sort(
      (a, b) =>
        Number(b.local) - Number(a.local) || b.count - a.count || a.label.localeCompare(b.label)
    )
    .map(({ hostId, label, count }) => ({ hostId, label, count }))
  const worktrees = repos.flatMap((repo) =>
    (worktreesByRepo[repo.id] ?? []).map((one) => ({ ...one, hostId: repo.hostId }))
  )
  const localRepoId = repos.find((repo) => repo.local)?.id ?? null
  return {
    key: name,
    repoId: opened?.repoId ?? localRepoId ?? repos[0].id,
    repoIds: repos.map((repo) => repo.id),
    localRepoId,
    name,
    workspaceCount: counted.reduce((sum, one) => sum + one.count, 0),
    latestWorktreeId: opened?.worktree.id ?? null,
    hosts,
    worktrees: worktrees.map((one) => ({ id: one.id, hostId: one.hostId })),
    lastActivityAt: newestOf(worktrees)?.lastActivityAt ?? 0
  }
}

/** Projects in first-seen order, one row per name, so a repo registered on five hosts reads once. */
export function teamSidebarProjects(
  repos: readonly TeamSidebarProjectRepo[],
  worktreesByRepo: Readonly<Record<string, readonly Workspace[]>>
): TeamSidebarProject[] {
  const byName = new Map<string, TeamSidebarProjectRepo[]>()
  for (const repo of repos) {
    const group = byName.get(repo.displayName)
    if (group) {
      group.push(repo)
    } else {
      byName.set(repo.displayName, [repo])
    }
  }
  return [...byName].map(([name, group]) => projectOf(name, group, worktreesByRepo))
}

export type TeamSidebarSelection =
  | {
      kind: 'lead'
      paneKey: string
      worktreeId: string | null
      /** The paired host the lead runs on, where its worktree opens (ORCA-1783). */
      executionHostId?: ExecutionHostId
      /** Its name as its row shows it, for the Home when its team is not read here. */
      name?: string
    }
  | {
      kind: 'member'
      paneKey: string
      worktreeId: string | null
      /** The paired host the member runs on, where its worktree opens (ORCA-1759). */
      executionHostId?: ExecutionHostId
    }
  | { kind: 'project'; repoId: string; worktreeId: string | null }

export type TeamSidebarFollow = {
  worktreeId: string | null
  rightTab: ActiveRightSidebarTab
  /** The member card the Team panel opens expanded. */
  focusPaneKey: string | null
}

/** A member row's selection: a paired host's member keeps its host, so its Home stays on its team. */
export function teamMemberSelectionOf(
  card: Pick<TeamSessionRef, 'paneKey' | 'worktreeId' | 'host'>
): TeamSidebarSelection {
  const environmentId = card.host.kind === 'remote' ? card.host.environmentId : null
  return {
    kind: 'member',
    paneKey: card.paneKey,
    worktreeId: card.worktreeId,
    ...(environmentId ? { executionHostId: toRuntimeExecutionHostId(environmentId) } : {})
  }
}

/** What the right sidebar shows for a selection: the agent's own Home, or the Explorer for a project. */
export function teamSidebarFollowOf(selection: TeamSidebarSelection): TeamSidebarFollow {
  return {
    worktreeId: selection.worktreeId,
    rightTab: selection.kind === 'project' ? 'explorer' : 'agent',
    focusPaneKey: selection.kind === 'member' ? selection.paneKey : null
  }
}

/** The next member that needs you after the selected one, wrapping; null when none does. */
export function nextMemberNeedingYou(
  members: readonly Pick<TeamMemberCard, 'paneKey' | 'needsYou' | 'status'>[],
  selectedPaneKey: string | null
): string | null {
  const needing = members.filter((card) => card.needsYou || card.status === 'attention')
  if (needing.length === 0) {
    return null
  }
  const at = members.findIndex((card) => card.paneKey === selectedPaneKey)
  const after = needing.find((card) => members.indexOf(card) > at)
  return (after ?? needing[0]).paneKey
}

const MAIN_BRANCHES = new Set(['main', 'master'])

/**
 * The lead row's branch: only when the lead works off the main checkout, which is where a lead
 * usually runs and so says nothing (ORCA-1783). An unknown checkout is judged by its branch name.
 */
export function teamSidebarLeadBranch(
  branch: string | null,
  isMainWorktree: boolean | null
): string | null {
  if (!branch || isMainWorktree === true) {
    return null
  }
  return isMainWorktree === false || !MAIN_BRANCHES.has(branch) ? branch : null
}

/**
 * The lead as Team's row draws it: the owner's question already shows in the Needs you line and the
 * rail badge, so the row keeps a plain state, with no question text or attention mark (ORCA-1783).
 */
export function teamSidebarLeadRowCard(lead: TeamLeadCard): TeamLeadCard {
  return lead.ownerAsk
    ? { ...lead, ownerAsk: null, status: teamLeadToneOfCondition(lead.condition) }
    : lead
}

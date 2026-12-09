import { teamHostText } from '@/components/team-panel/team-card-text'
import type { GameOwnerQuestion } from '../../../../shared/orchestrator-game-owner-questions'
import type { ActiveRightSidebarTab } from '../../../../shared/ui-chrome-types'
import type { TeamMemberCard } from '../../../../shared/team-panel-model-types'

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

export type TeamSidebarProject = {
  repoId: string
  name: string
  workspaceCount: number
  /** The workspace a click opens; null when the project has none loaded. */
  latestWorktreeId: string | null
}

export function teamSidebarProjects(
  repos: readonly { id: string; displayName: string }[],
  worktreesByRepo: Readonly<Record<string, readonly { id: string; lastActivityAt: number }[]>>
): TeamSidebarProject[] {
  return repos.map((repo) => {
    const worktrees = worktreesByRepo[repo.id] ?? []
    let latest: { id: string; lastActivityAt: number } | null = null
    for (const one of worktrees) {
      if (!latest || one.lastActivityAt > latest.lastActivityAt) {
        latest = one
      }
    }
    return {
      repoId: repo.id,
      name: repo.displayName,
      workspaceCount: worktrees.length,
      latestWorktreeId: latest?.id ?? null
    }
  })
}

export type TeamSidebarSelection =
  | { kind: 'lead'; paneKey: string; worktreeId: string | null }
  | { kind: 'member'; paneKey: string; worktreeId: string | null }
  | { kind: 'project'; repoId: string; worktreeId: string | null }

export type TeamSidebarFollow = {
  worktreeId: string | null
  rightTab: ActiveRightSidebarTab
  /** The member card the Team panel opens expanded. */
  focusPaneKey: string | null
}

/** What the right sidebar shows for a selection: the Team panel for agents, the Explorer for a project. */
export function teamSidebarFollowOf(selection: TeamSidebarSelection): TeamSidebarFollow {
  return {
    worktreeId: selection.worktreeId,
    rightTab: selection.kind === 'project' ? 'explorer' : 'team',
    focusPaneKey: selection.kind === 'member' ? selection.paneKey : null
  }
}

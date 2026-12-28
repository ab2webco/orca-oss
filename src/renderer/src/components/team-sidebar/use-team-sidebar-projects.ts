import { useMemo } from 'react'
import { useNow } from '@/components/dashboard/useNow'
import { hostPaneKeyOf } from '@/components/team-panel/team-panel-lead-read'
import { useAppStore } from '@/store'
import { useGameInboxAppState } from '@/components/game-inbox/game-inbox-app-state'
import { getRepoExecutionHostId, LOCAL_EXECUTION_HOST_ID } from '../../../../shared/execution-host'
import { translate } from '@/i18n/i18n'
import { teamSidebarProjects } from './team-sidebar-model'
import { useTeamSidebarHostLabel } from './team-sidebar-host-label'
import { teamSidebarRepoHostResolver } from './team-sidebar-repo-host'
import type { TeamSidebarSeenMembers } from './team-sidebar-lead-member-card'
import type { TeamSidebarLeadRow } from './team-sidebar-leads'
import {
  teamSidebarLiveOf,
  teamSidebarProjectLive,
  type TeamSidebarLive,
  type TeamSidebarLiveCount
} from './team-sidebar-live'
import type { TeamSidebarProjectEntry } from './team-sidebar-project-list'

/** A project row's entry and what its leads' hosts count that no row here shows. */
export type TeamSidebarProjectRow = TeamSidebarProjectEntry & {
  leads: TeamSidebarLeadRow[]
  unseen: TeamSidebarLiveCount
}

type LiveInputs = Pick<
  ReturnType<typeof useAppStore.getState>,
  'agentStatusByPaneKey' | 'tabsByWorktree'
>

/**
 * Why a string: the status map changes on every agent ping; the sidebar redraws only when a count
 * does. Why the cache: the store runs every selector on any change, so counting waits for its inputs.
 */
// Why a clock: a silent row decays to idle at 30 minutes with no store change to redraw the count.
const LIVE_REFRESH_MS = 30_000

function liveSignatureSelector(
  offlineLeads: ReadonlySet<string>,
  now: number
): (state: LiveInputs) => string {
  let last: { statuses: unknown; tabs: unknown; signature: string } | null = null
  return (state) => {
    if (last?.statuses === state.agentStatusByPaneKey && last.tabs === state.tabsByWorktree) {
      return last.signature
    }
    const live = teamSidebarLiveOf(
      state.agentStatusByPaneKey.values(),
      state.tabsByWorktree,
      offlineLeads,
      now
    )
    const signature = JSON.stringify([
      [...live.byWorktree],
      [...live.membersByLeadPane],
      [...live.offlineMembers]
    ])
    last = { statuses: state.agentStatusByPaneKey, tabs: state.tabsByWorktree, signature }
    return signature
  }
}

function liveOfSignature(signature: string): TeamSidebarLive {
  const [byWorktree, membersByLeadPane, offlineMembers] = JSON.parse(signature) as [
    [string, TeamSidebarLiveCount][],
    [string, TeamSidebarSeenMembers][],
    string[]
  ]
  return {
    byWorktree: new Map(byWorktree),
    membersByLeadPane: new Map(membersByLeadPane),
    offlineMembers: new Set(offlineMembers)
  }
}

/** Open owner questions per project name, from every host's Inbox read. */
function useQuestionsByProject(): ReadonlyMap<string, number> {
  const hosts = useGameInboxAppState((s) => s.hosts)
  return useMemo(() => {
    const byName = new Map<string, number>()
    for (const host of hosts) {
      for (const project of host.projects) {
        byName.set(project.repoName, (byName.get(project.repoName) ?? 0) + project.questions.length)
      }
    }
    return byName
  }, [hosts])
}

/** Open owner questions of one project, from every host's Inbox read (ORCA-1783). */
export function useTeamSidebarProjectQuestions(name: string): number {
  return useQuestionsByProject().get(name) ?? 0
}

/** Every project with its hosts, its leads and its live counts, one row per name (ORCA-1757). */
export function useTeamSidebarProjectRows(leads: readonly TeamSidebarLeadRow[]): {
  rows: TeamSidebarProjectRow[]
  live: TeamSidebarLive
} {
  const repos = useAppStore((s) => s.repos)
  const worktreesByRepo = useAppStore((s) => s.worktreesByRepo)
  const environments = useAppStore((s) => s.runtimeEnvironments)
  const catalogLoaded = useAppStore((s) => s.runtimeEnvironmentCatalogHydrated)
  const unlinkedByHost = useAppStore((s) => s.pairedHostUnlinkedRepoIds)
  const hostLabelOf = useTeamSidebarHostLabel()
  // Why no clock: a row counts as its card reads it, with no age cut to re-run (ORCA-1783).
  // Why a string key: the leads array is new on every read, its offline ones rarely change.
  const offlineKey = leads
    .filter((lead) => lead.offline && lead.paneKey)
    .map((lead) => hostPaneKeyOf(lead.paneKey ?? ''))
    .sort()
    .join('\n')
  const now = useNow(LIVE_REFRESH_MS)
  const selectSignature = useMemo(
    () => liveSignatureSelector(new Set(offlineKey ? offlineKey.split('\n') : []), now),
    [offlineKey, now]
  )
  const signature = useAppStore(selectSignature)
  const live = useMemo(() => liveOfSignature(signature), [signature])
  const questions = useQuestionsByProject()
  const projects = useMemo(() => {
    const hostOf = teamSidebarRepoHostResolver(environments, catalogLoaded)
    const withHosts = repos.map((repo) => {
      const resolved = hostOf(getRepoExecutionHostId(repo))
      const { hostId } = resolved
      const linked = resolved.linked && !unlinkedByHost?.[hostId]?.includes(repo.id)
      const label = hostLabelOf(hostId)
      return {
        id: repo.id,
        displayName: repo.displayName,
        hostId,
        hostLabel: linked
          ? label
          : translate('teamSidebar.projects.hostNotLinked', '{{host}} (not linked)', {
              host: label
            }),
        local: hostId === LOCAL_EXECUTION_HOST_ID,
        linked
      }
    })
    return teamSidebarProjects(withHosts, worktreesByRepo)
  }, [catalogLoaded, environments, hostLabelOf, repos, unlinkedByHost, worktreesByRepo])
  const rows = useMemo(
    () =>
      projects.map((project): TeamSidebarProjectRow => {
        const own = leads.filter((lead) => lead.projectName === project.name)
        const count = teamSidebarProjectLive(
          project.worktrees.map((one) => one.id),
          own,
          live
        )
        return {
          ...project,
          working: count.working,
          needsYou: count.waiting + (questions.get(project.name) ?? 0),
          hasLead: own.length > 0,
          leads: own,
          unseen: count.unseen
        }
      }),
    [leads, live, projects, questions]
  )
  return { rows, live }
}

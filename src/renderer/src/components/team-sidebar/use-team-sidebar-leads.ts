import { useEffect, useMemo } from 'react'
import { create } from 'zustand'
import { useShallow } from 'zustand/react/shallow'
import { useAppStore } from '@/store'
import { gameInboxTargetOf } from '@/components/game-inbox/game-owner-questions-client'
import { readTeamLeadRoster } from '@/components/team-panel/team-panel-lead-read'
import type { GameLeadTeamCount } from '../../../../shared/orchestrator-game-lead-teams'
import { readTeamLeadTeams } from './team-sidebar-lead-teams-read'
import { useTeamSidebarHostLabel } from './team-sidebar-host-label'
import {
  getRepoExecutionHostId,
  LOCAL_EXECUTION_HOST_ID,
  type ExecutionHostId
} from '../../../../shared/execution-host'
import {
  teamSidebarLeadSources,
  teamSidebarLeads,
  type TeamSidebarLeadListing,
  type TeamSidebarLeadRow
} from './team-sidebar-leads'

// Why 30 s: game.leads is each host's in-memory registry, as cheap as the sidebar crown's poll.
const LEADS_REFRESH_MS = 30_000

type LeadsByHost = Readonly<Record<string, readonly TeamSidebarLeadListing[]>>
type TeamsByHost = Readonly<Record<string, readonly GameLeadTeamCount[] | null>>

// Why a store: Team and Workspaces swap on the rail, and the block must not blink empty on each swap.
const useLeadsByHostStore = create<{
  byHost: LeadsByHost
  teamsByHost: TeamsByHost
  /** Hosts whose last leads read failed. */
  offline: Readonly<Record<string, boolean>>
}>(() => ({
  byHost: {},
  teamsByHost: {},
  offline: {}
}))

// Why shallow: the poll restarts only when the set of registries changes, not on every repo edit.
function useLeadSourceIds(): ExecutionHostId[] {
  return useAppStore(
    useShallow((s) => teamSidebarLeadSources(s.repos.map((repo) => getRepoExecutionHostId(repo))))
  )
}

function usePollLeads(hostIds: readonly ExecutionHostId[]): void {
  useEffect(() => {
    let live = true
    const refresh = (): void => {
      for (const hostId of hostIds) {
        readTeamLeadRoster(gameInboxTargetOf(hostId))
          .then((roster) => {
            if (live) {
              useLeadsByHostStore.setState((s) => ({
                byHost: { ...s.byHost, [hostId]: roster.leads },
                offline: { ...s.offline, [hostId]: false }
              }))
            }
          })
          // Why keep the last read: one failed read of a paired host does not erase its lead.
          .catch(() => {
            if (live) {
              useLeadsByHostStore.setState((s) => ({ offline: { ...s.offline, [hostId]: true } }))
            }
          })
        readTeamLeadTeams(gameInboxTargetOf(hostId))
          .then((teams) => {
            if (live) {
              useLeadsByHostStore.setState((s) => ({
                teamsByHost: { ...s.teamsByHost, [hostId]: teams }
              }))
            }
          })
          .catch(() => undefined)
      }
    }
    refresh()
    const timer = setInterval(refresh, LEADS_REFRESH_MS)
    return () => {
      live = false
      clearInterval(timer)
    }
  }, [hostIds])
}

/** The live leads of every host that holds a project, one row each, the open project's first. */
export function useTeamSidebarLeads(): TeamSidebarLeadRow[] {
  const hostIds = useLeadSourceIds()
  usePollLeads(hostIds)
  const byHost = useLeadsByHostStore((s) => s.byHost)
  const teamsByHost = useLeadsByHostStore((s) => s.teamsByHost)
  const offline = useLeadsByHostStore((s) => s.offline)
  const hostLabelOf = useTeamSidebarHostLabel()
  const repos = useAppStore((s) => s.repos)
  const worktreesByRepo = useAppStore((s) => s.worktreesByRepo)
  const activeWorktreeId = useAppStore((s) => s.activeWorktreeId)
  const rows = useMemo(() => {
    const nameOfRepo = new Map(repos.map((repo) => [repo.id, repo.displayName]))
    const projectOfWorktree = (worktreeId: string): string | null => {
      for (const [repoId, worktrees] of Object.entries(worktreesByRepo)) {
        if (worktrees.some((one) => one.id === worktreeId)) {
          return nameOfRepo.get(repoId) ?? null
        }
      }
      return null
    }
    const hosts = hostIds.map((hostId) => ({
      hostId,
      hostLabel: hostLabelOf(hostId),
      local: hostId === LOCAL_EXECUTION_HOST_ID,
      leads: byHost[hostId] ?? [],
      teams: teamsByHost[hostId] ?? null,
      offline: offline[hostId] === true
    }))
    const openProject = activeWorktreeId ? projectOfWorktree(activeWorktreeId) : null
    return teamSidebarLeads(hosts, projectOfWorktree, openProject)
  }, [activeWorktreeId, byHost, hostIds, hostLabelOf, offline, repos, teamsByHost, worktreesByRepo])
  // Why published: Go to lead runs outside React and must cycle the same list the Leads block shows.
  useEffect(() => {
    useTeamSidebarLeadRowsStore.setState({ rows })
  }, [rows])
  return rows
}

/** The last Leads list a view drew, for the Go to lead shortcut. */
export const useTeamSidebarLeadRowsStore = create<{ rows: TeamSidebarLeadRow[] }>(() => ({
  rows: []
}))

import { useEffect, useMemo } from 'react'
import { create } from 'zustand'
import { useShallow } from 'zustand/react/shallow'
import { useAppStore } from '@/store'
import { gameInboxTargetOf } from '@/components/game-inbox/game-owner-questions-client'
import { readTeamLeadRoster } from '@/components/team-panel/team-panel-lead-read'
import { hasRuntimeRpcErrorCode } from '@/runtime/runtime-rpc-result'
import { onRuntimeGraphFirstPublished } from '@/runtime/runtime-graph-published'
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
// Why soon: a host restoring a lead after a restart names it once its pane is back, within seconds.
const RESTORING_REREAD_MS = 2_000

type LeadsByHost = Readonly<Record<string, readonly TeamSidebarLeadListing[]>>
type TeamsByHost = Readonly<Record<string, readonly GameLeadTeamCount[] | null>>
/**
 * How a host's last leads read went: `failed` keeps its earlier list, which may now be wrong, and a
 * host still restoring a lead after a restart stays `pending`, since it cannot yet say who leads.
 */
export type TeamLeadReadState = 'pending' | 'ok' | 'failed'
type ReadsByHost = Readonly<Record<string, TeamLeadReadState>>

// Why a store: Team and Workspaces swap on the rail, and the block must not blink empty on each swap.
const useLeadsByHostStore = create<{
  byHost: LeadsByHost
  teamsByHost: TeamsByHost
  readsByHost: ReadsByHost
}>(() => ({
  byHost: {},
  teamsByHost: {},
  readsByHost: {}
}))

// Why shallow: the poll restarts only when the set of registries changes, not on every repo edit.
function useLeadSourceIds(): ExecutionHostId[] {
  return useAppStore(
    useShallow((s) => teamSidebarLeadSources(s.repos.map((repo) => getRepoExecutionHostId(repo))))
  )
}

// Why one poller for every view: the Team view, the + menus and the first run all ask the same hosts.
const poll: {
  users: number
  key: string | null
  hostIds: readonly ExecutionHostId[]
  timer: ReturnType<typeof setInterval> | null
} = { users: 0, key: null, hostIds: [], timer: null }

function readLeadsOf(
  hostIds: readonly ExecutionHostId[],
  only: readonly ExecutionHostId[] = hostIds
): void {
  // Why drop a read of a replaced host set: its hosts may no longer hold any project here.
  const current = (): boolean => poll.hostIds === hostIds
  for (const hostId of only) {
    readTeamLeadRoster(gameInboxTargetOf(hostId))
      .then((roster) => {
        if (current()) {
          const restoring = roster.restoring.length > 0
          useLeadsByHostStore.setState((s) => ({
            byHost: { ...s.byHost, [hostId]: roster.leads },
            readsByHost: { ...s.readsByHost, [hostId]: restoring ? 'pending' : 'ok' }
          }))
          if (restoring) {
            setTimeout(() => current() && readLeadsOf(hostIds, [hostId]), RESTORING_REREAD_MS)
          }
        }
      })
      // Why keep the last list: one failed read of a paired host does not erase its lead.
      .catch((error: unknown) => {
        if (current()) {
          // Why ok: a host older than game.leads keeps no lead registry to read.
          const state = hasRuntimeRpcErrorCode(error, 'method_not_found') ? 'ok' : 'failed'
          useLeadsByHostStore.setState((s) => ({
            readsByHost: { ...s.readsByHost, [hostId]: state }
          }))
        }
      })
    readTeamLeadTeams(gameInboxTargetOf(hostId))
      .then((teams) => {
        if (current()) {
          useLeadsByHostStore.setState((s) => ({
            teamsByHost: { ...s.teamsByHost, [hostId]: teams }
          }))
        }
      })
      .catch(() => undefined)
  }
}

function usePollLeads(hostIds: readonly ExecutionHostId[]): void {
  useEffect(() => {
    const key = hostIds.join('\u0000')
    poll.users += 1
    if (poll.key !== key) {
      poll.key = key
      poll.hostIds = hostIds
      readLeadsOf(hostIds)
    }
    poll.timer ??= setInterval(() => readLeadsOf(poll.hostIds), LEADS_REFRESH_MS)
    return () => {
      poll.users -= 1
      if (poll.users === 0 && poll.timer) {
        clearInterval(poll.timer)
        poll.timer = null
        poll.key = null
      }
    }
  }, [hostIds])
  // Why: after a reload a host lists its lead only once it has this window's panes again.
  useEffect(() => onRuntimeGraphFirstPublished(() => refreshTeamSidebarLeads()), [])
}

/** Reads every host's leads now, as a + menu opening or Check again asks, instead of at the next poll. */
export function refreshTeamSidebarLeads(): void {
  if (poll.users > 0) {
    readLeadsOf(poll.hostIds)
  }
}

/** Each lead registry's last read; one not answered yet is `pending`. */
export function useTeamLeadReads(): { hostId: ExecutionHostId; state: TeamLeadReadState }[] {
  const hostIds = useLeadSourceIds()
  const reads = useLeadsByHostStore((s) => s.readsByHost)
  return useMemo(
    () => hostIds.map((hostId) => ({ hostId, state: reads[hostId] ?? 'pending' })),
    [hostIds, reads]
  )
}

/** The live leads of every host that holds a project, one row each, the open project's first. */
export function useTeamSidebarLeads(): TeamSidebarLeadRow[] {
  const hostIds = useLeadSourceIds()
  usePollLeads(hostIds)
  const byHost = useLeadsByHostStore((s) => s.byHost)
  const teamsByHost = useLeadsByHostStore((s) => s.teamsByHost)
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
      teams: teamsByHost[hostId] ?? null
    }))
    const openProject = activeWorktreeId ? projectOfWorktree(activeWorktreeId) : null
    return teamSidebarLeads(hosts, projectOfWorktree, openProject)
  }, [activeWorktreeId, byHost, hostIds, hostLabelOf, repos, teamsByHost, worktreesByRepo])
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

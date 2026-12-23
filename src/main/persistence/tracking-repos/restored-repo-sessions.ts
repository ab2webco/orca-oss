import type { WorkspaceSessionState } from '../../../shared/workspace-session-state-types'
import { getRepoExecutionHostId, parseExecutionHostId } from '../../../shared/execution-host'
import type { StoreOwnedPersistedState } from '../loading-store/store-owned-state'
import { mergeWorkspaceSessions } from './worktree-identity-merge'
import { holdSleepingAgents } from './held-sleeping-agents'

type AnyRecord = Record<string, unknown>

const WORKTREE_KEYED_FIELDS = [
  'tabsByWorktree',
  'openFilesByWorktree',
  'activeFileIdByWorktree',
  'activeBrowserTabIdByWorktree',
  'activeTabTypeByWorktree',
  'activeTabIdByWorktree',
  'browserTabsByWorktree',
  'unifiedTabs',
  'tabGroups',
  'tabGroupLayouts',
  'activeGroupIdByWorktree',
  'lastVisitedAtByWorktreeId',
  'defaultTerminalTabsAppliedByWorktreeId'
] as const satisfies readonly (keyof WorkspaceSessionState)[]

const WORKTREE_PREFIX = 'worktree:'

function isRecord(value: unknown): value is AnyRecord {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value)
}

function worktreeIdOf(entry: unknown): string | undefined {
  const first = Array.isArray(entry) ? entry[0] : entry
  return isRecord(first) && typeof first.worktreeId === 'string' ? first.worktreeId : undefined
}

/** Takes out of `session` every entry `owns` claims, the way the renderer splits a session by host. */
function takeOwnedEntries(
  session: WorkspaceSessionState,
  owns: (worktreeId: string) => boolean
): WorkspaceSessionState | null {
  const fields = session as unknown as Record<string, unknown>
  const moved: Record<string, AnyRecord | string[]> = {}
  const tabIds = new Set<string>()
  const filePaths = new Set<string>()
  const take = (field: string, key: string) => {
    const from = fields[field] as AnyRecord
    ;((moved[field] ??= {}) as AnyRecord)[key] = from[key]
    delete from[key]
  }
  const takeWhere = (
    field: keyof WorkspaceSessionState,
    test: (key: string, v: unknown) => boolean
  ) => {
    const record = fields[field]
    for (const [key, value] of isRecord(record) ? Object.entries(record) : []) {
      if (test(key, value)) {
        take(field, key)
      }
    }
  }
  for (const field of WORKTREE_KEYED_FIELDS) {
    takeWhere(field, (key, value) => {
      if (!owns(key.startsWith(WORKTREE_PREFIX) ? key.slice(WORKTREE_PREFIX.length) : key)) {
        return false
      }
      for (const item of Array.isArray(value) ? value : []) {
        if (field === 'tabsByWorktree' || field === 'unifiedTabs') {
          tabIds.add((item as { id: string }).id)
        } else if (field === 'openFilesByWorktree') {
          filePaths.add((item as { filePath: string }).filePath)
        }
      }
      return true
    })
  }
  const ownedEntry = (_key: string, value: unknown) => {
    const worktreeId = worktreeIdOf(value)
    return worktreeId !== undefined && owns(worktreeId)
  }
  takeWhere('terminalLayoutsByTabId', (key) => tabIds.has(key))
  takeWhere('remoteSessionIdsByTabId', (key) => tabIds.has(key))
  takeWhere('terminalPtyIncarnationsByPaneKey', (key) =>
    tabIds.has(key.slice(0, key.lastIndexOf(':')))
  )
  takeWhere('markdownFrontmatterVisible', (key) => filePaths.has(key))
  takeWhere('sleepingAgentSessionsByPaneKey', ownedEntry)
  takeWhere('terminalSurfaceTombstonesByPaneKey', ownedEntry)
  takeWhere('browserPagesByWorkspace', ownedEntry)
  const shutdown = session.activeWorktreeIdsOnShutdown
  if (shutdown?.some(owns)) {
    moved.activeWorktreeIdsOnShutdown = shutdown.filter(owns)
    session.activeWorktreeIdsOnShutdown = shutdown.filter((one) => !owns(one))
  }
  return Object.keys(moved).length > 0 ? (moved as unknown as WorkspaceSessionState) : null
}

/**
 * While a project was stamped with a paired host, the renderer saved its tabs in that host's store;
 * once it is this computer's again they belong in the local one, or boot routes them to that host.
 */
export function moveRestoredRepoSessionsToLocal(
  state: StoreOwnedPersistedState,
  repoId: string
): void {
  const prefix = `${repoId}::`
  const owns = (worktreeId: string) => worktreeId.startsWith(prefix)
  for (const [hostId, session] of Object.entries(state.workspaceSessionsByHostId ?? {})) {
    if (!session || parseExecutionHostId(hostId)?.kind !== 'runtime') {
      continue
    }
    // Why: repo ids can repeat across hosts; keys of that host's own record stay with it.
    if (state.repos.some((repo) => repo.id === repoId && getRepoExecutionHostId(repo) === hostId)) {
      continue
    }
    const moved = takeOwnedEntries(session, owns)
    if (moved) {
      holdSleepingAgents(moved)
      state.workspaceSession = mergeWorkspaceSessions(state.workspaceSession, moved)
    }
  }
}

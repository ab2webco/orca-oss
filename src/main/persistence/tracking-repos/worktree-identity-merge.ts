import type { WorkspaceSessionState } from '../../../shared/workspace-session-state-types'
import { worktreeWorkspaceKey } from '../../../shared/workspace-scope'
import type { StoreOwnedPersistedState } from '../loading-store/store-owned-state'
import { migrateWorktreeIdentity } from './worktree-identity-migration'

const LIST_FIELDS = [
  'tabsByWorktree',
  'openFilesByWorktree',
  'browserTabsByWorktree',
  'unifiedTabs',
  'tabGroups'
] as const satisfies readonly (keyof WorkspaceSessionState)[]

const KEPT_FIELDS = [
  'activeFileIdByWorktree',
  'activeBrowserTabIdByWorktree',
  'activeTabTypeByWorktree',
  'activeTabIdByWorktree',
  'tabGroupLayouts',
  'activeGroupIdByWorktree',
  'lastVisitedAtByWorktreeId',
  'defaultTerminalTabsAppliedByWorktreeId'
] as const satisfies readonly (keyof WorkspaceSessionState)[]

const BY_ID_FIELDS = [
  'terminalLayoutsByTabId',
  'markdownFrontmatterVisible',
  'browserPagesByWorkspace',
  'remoteSessionIdsByTabId',
  'sleepingAgentSessionsByPaneKey',
  'terminalPtyIncarnationsByPaneKey',
  'terminalSurfaceTombstonesByPaneKey'
] as const satisfies readonly (keyof WorkspaceSessionState)[]

type AnyRecord = Record<string, unknown>

function retagged(value: unknown, worktreeId: string): unknown {
  return value && typeof value === 'object' && 'worktreeId' in value
    ? { ...value, worktreeId }
    : value
}

/** Folds `fromKey` into `toKey` of one session: lists are joined (the target's first), anything else keeps the target's. */
function foldSessionKey(
  session: WorkspaceSessionState,
  fromKey: string,
  toKey: string,
  worktreeId: string
): void {
  const fields = session as unknown as Record<string, AnyRecord | undefined>
  for (const field of LIST_FIELDS) {
    const record = fields[field]
    if (record && fromKey in record && toKey in record) {
      const moved = (record[fromKey] as unknown[]).map((item) => retagged(item, worktreeId))
      record[toKey] = [...(record[toKey] as unknown[]), ...moved]
      delete record[fromKey]
    }
  }
  for (const field of KEPT_FIELDS) {
    const record = fields[field]
    if (record && fromKey in record && toKey in record) {
      delete record[fromKey]
    }
  }
}

function dropKeyWhereTargetHasOne(record: AnyRecord | undefined, from: string, to: string): void {
  if (record && from in record && to in record) {
    delete record[from]
  }
}

/**
 * Re-keys a worktree like `migrateWorktreeIdentity`, but when `newWorktreeId` already holds state it
 * merges instead of skipping: both sides' tabs, groups, files and sleeping agents stay reachable under
 * the survivor, and nothing is left under the old id.
 */
export function mergeWorktreeIdentity(
  state: StoreOwnedPersistedState,
  oldWorktreeId: string,
  newWorktreeId: string
): boolean {
  if (oldWorktreeId === newWorktreeId) {
    return false
  }
  const oldKey = worktreeWorkspaceKey(oldWorktreeId)
  const newKey = worktreeWorkspaceKey(newWorktreeId)
  const sessions = [state.workspaceSession, ...Object.values(state.workspaceSessionsByHostId ?? {})]
  for (const session of sessions) {
    if (session) {
      foldSessionKey(session, oldWorktreeId, newWorktreeId, newWorktreeId)
      foldSessionKey(session, oldKey, newKey, newWorktreeId)
    }
  }
  dropKeyWhereTargetHasOne(state.worktreeLineageById, oldWorktreeId, newWorktreeId)
  dropKeyWhereTargetHasOne(state.workspaceLineageByChildKey, oldKey, newKey)
  for (const selections of Object.values(state.mobileClientTabSelectionsByDeviceId ?? {})) {
    dropKeyWhereTargetHasOne(selections, oldWorktreeId, newWorktreeId)
  }
  dropKeyWhereTargetHasOne(state.ui?.showDotfilesByWorktree, oldWorktreeId, newWorktreeId)
  const keptMeta = state.worktreeMeta[newWorktreeId]
  const hadOldMeta = oldWorktreeId in state.worktreeMeta
  if (keptMeta && hadOldMeta) {
    delete state.worktreeMeta[oldWorktreeId]
  }
  const changed = migrateWorktreeIdentity(state, oldWorktreeId, newWorktreeId)
  for (const session of sessions) {
    if (session?.activeWorktreeIdsOnShutdown) {
      session.activeWorktreeIdsOnShutdown = [...new Set(session.activeWorktreeIdsOnShutdown)]
    }
  }
  return changed || (!!keptMeta && hadOldMeta)
}

/** Joins two sessions of the same host: `target` wins where both hold a single value, lists are joined. */
export function mergeWorkspaceSessions(
  target: WorkspaceSessionState,
  source: WorkspaceSessionState
): WorkspaceSessionState {
  const merged = { ...source, ...target } as unknown as Record<string, unknown>
  for (const field of [
    'activeRepoId',
    'activeWorktreeId',
    'activeWorkspaceKey',
    'activeTabId'
  ] as const) {
    merged[field] = target[field] ?? source[field] ?? null
  }
  const from = source as unknown as Record<string, AnyRecord | undefined>
  const into = target as unknown as Record<string, AnyRecord | undefined>
  for (const field of LIST_FIELDS) {
    const combined: Record<string, unknown[]> = { ...(from[field] as Record<string, unknown[]>) }
    for (const [key, list] of Object.entries((into[field] ?? {}) as Record<string, unknown[]>)) {
      combined[key] = [...list, ...(combined[key] ?? [])]
    }
    if (from[field] || into[field]) {
      merged[field] = combined
    }
  }
  for (const field of [...KEPT_FIELDS, ...BY_ID_FIELDS]) {
    if (from[field] || into[field]) {
      merged[field] = { ...from[field], ...into[field] }
    }
  }
  merged.tabsByWorktree ??= {}
  merged.terminalLayoutsByTabId ??= {}
  const revisions: Record<string, number> = { ...source.terminalTopologyRevisionByRepoId }
  for (const [repoId, revision] of Object.entries(target.terminalTopologyRevisionByRepoId ?? {})) {
    revisions[repoId] = Math.max(revision, revisions[repoId] ?? 0)
  }
  if (source.terminalTopologyRevisionByRepoId || target.terminalTopologyRevisionByRepoId) {
    merged.terminalTopologyRevisionByRepoId = revisions
  }
  for (const field of ['activeWorktreeIdsOnShutdown', 'activeConnectionIdsAtShutdown'] as const) {
    if (source[field] || target[field]) {
      merged[field] = [...new Set([...(target[field] ?? []), ...(source[field] ?? [])])]
    }
  }
  return merged as unknown as WorkspaceSessionState
}

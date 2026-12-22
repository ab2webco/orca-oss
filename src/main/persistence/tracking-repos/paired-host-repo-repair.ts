import type { Repo } from '../../../shared/types'
import {
  getRepoExecutionHostId,
  LOCAL_EXECUTION_HOST_ID,
  parseExecutionHostId,
  toRuntimeExecutionHostId,
  type ExecutionHostId
} from '../../../shared/execution-host'
import { normalizeRuntimePathForComparison } from '../../../shared/cross-platform-path'
import type { StoreOwnedPersistedState } from '../loading-store/store-owned-state'
import { migrateWorktreeIdentity } from './worktree-identity-migration'

type EvidenceState = {
  worktreeMeta?: Readonly<Record<string, { hostId?: string | null } | undefined>>
  workspaceSession?: { tabsByWorktree?: Readonly<Record<string, readonly unknown[]>> }
  settings?: { orchestratorGameProjects?: Readonly<Record<string, unknown>> }
}

export type SavedRuntimeEnvironment = { id: string; name: string }

export type HostCatalogRepo = Pick<Repo, 'id' | 'path'> & { canonicalKey: string | null }

/**
 * Whether this computer runs the repo's workspaces itself: a worktree recorded on the local host,
 * a tab in the local session, or this machine's lead settings for it. A paired host's record has none.
 */
export function repoHasLocalEvidence(state: EvidenceState, repoId: string): boolean {
  const prefix = `${repoId}::`
  for (const [worktreeId, meta] of Object.entries(state.worktreeMeta ?? {})) {
    if (worktreeId.startsWith(prefix) && meta?.hostId === LOCAL_EXECUTION_HOST_ID) {
      return true
    }
  }
  const tabs = state.workspaceSession?.tabsByWorktree ?? {}
  if (Object.entries(tabs).some(([id, list]) => id.startsWith(prefix) && list.length > 0)) {
    return true
  }
  return state.settings?.orchestratorGameProjects?.[repoId] !== undefined
}

function isLocalRepo(repo: Repo): boolean {
  return getRepoExecutionHostId(repo) === LOCAL_EXECUTION_HOST_ID
}

function samePath(a: string, b: string): boolean {
  return normalizeRuntimePathForComparison(a) === normalizeRuntimePathForComparison(b)
}

/** Moves every repo-id-keyed record from `fromId` to `toId`; the target's own entries win. */
function moveRepoKeyedState(state: StoreOwnedPersistedState, fromId: string, toId: string): void {
  const fromPrefix = `${fromId}::`
  for (const worktreeId of Object.keys(state.worktreeMeta)) {
    if (!worktreeId.startsWith(fromPrefix)) {
      continue
    }
    const target = `${toId}::${worktreeId.slice(fromPrefix.length)}`
    if (!(target in state.worktreeMeta)) {
      migrateWorktreeIdentity(state, worktreeId, target)
    }
  }
  const projects = state.settings.orchestratorGameProjects
  if (projects?.[fromId]) {
    state.settings.orchestratorGameProjects = {
      ...projects,
      [toId]: { ...projects[fromId], ...projects[toId] }
    }
    delete state.settings.orchestratorGameProjects[fromId]
  }
  const presets = state.sparsePresetsByRepo[fromId]
  if (presets) {
    const kept = state.sparsePresetsByRepo[toId] ?? []
    const names = new Set(kept.map((preset) => preset.name))
    state.sparsePresetsByRepo[toId] = [
      ...kept,
      ...presets.filter((preset) => !names.has(preset.name))
    ]
    delete state.sparsePresetsByRepo[fromId]
  }
  const retired = state.retiredWorktreeNamesByRepo
  const moved = retired?.[fromId]
  if (retired && moved) {
    const kept = retired[toId]
    retired[toId] = kept
      ? {
          exhaustedTiers: Math.max(kept.exhaustedTiers, moved.exhaustedTiers),
          names: [...new Set([...kept.names, ...moved.names])]
        }
      : moved
    delete retired[fromId]
  }
}

function withHost(repo: Repo, hostId: ExecutionHostId | null): Repo {
  const { executionHostId: _dropped, ...rest } = repo
  return hostId ? { ...rest, executionHostId: hostId } : rest
}

/**
 * Load-time repair of records a paired host's setup stamped onto this computer's own project (ORCA-1808):
 * one with local evidence goes back to local, absorbing a same-path local twin so none of its settings
 * or sessions are lost; one stamped with an environment's name takes that environment's id.
 */
export function repairPairedHostRepoRecords(
  state: StoreOwnedPersistedState,
  environments: readonly SavedRuntimeEnvironment[]
): boolean {
  let changed = false
  // Why: the loop replaces state.repos, so it walks the array it started from.
  const original = state.repos
  for (const repo of original) {
    const host = parseExecutionHostId(repo.executionHostId)
    if (host?.kind !== 'runtime' || repo.connectionId) {
      continue
    }
    const index = state.repos.indexOf(repo)
    if (repoHasLocalEvidence(state, repo.id)) {
      const twin = state.repos.find(
        (one) => one !== repo && isLocalRepo(one) && samePath(one.path, repo.path)
      )
      if (twin) {
        moveRepoKeyedState(state, twin.id, repo.id)
        state.repos = state.repos.filter((one) => one !== twin)
      }
      state.repos[state.repos.indexOf(repo)] = withHost(repo, null)
      changed = true
      continue
    }
    if (environments.some((environment) => environment.id === host.environmentId)) {
      continue
    }
    const named = environments.filter((environment) => environment.name === host.environmentId)
    if (named.length === 1) {
      state.repos[index] = withHost(repo, toRuntimeExecutionHostId(named[0].id))
      changed = true
    }
  }
  return changed
}

/**
 * Re-links this computer's copy of a paired host's record whose id that host no longer lists, by git
 * remote and path on that same host only; a record with local evidence is never moved to a host.
 * Returns the ids it could not match, which stay as they are for the person to resolve.
 */
export function relinkStaleHostRepos(
  state: StoreOwnedPersistedState,
  hostId: ExecutionHostId,
  catalog: readonly HostCatalogRepo[]
): { changed: boolean; unlinkedRepoIds: string[] } {
  const listed = new Set(catalog.map((one) => one.id))
  const unlinkedRepoIds: string[] = []
  let changed = false
  // Why: the loop replaces state.repos, so it walks the array it started from.
  const original = state.repos
  for (const repo of original) {
    if (getRepoExecutionHostId(repo) !== hostId || listed.has(repo.id) || repo.connectionId) {
      continue
    }
    if (repoHasLocalEvidence(state, repo.id)) {
      continue
    }
    const key = repo.gitRemoteIdentity?.canonicalKey ?? null
    const matches = key
      ? catalog.filter((one) => one.canonicalKey === key && samePath(one.path, repo.path))
      : []
    if (matches.length !== 1) {
      unlinkedRepoIds.push(repo.id)
      continue
    }
    const toId = matches[0].id
    moveRepoKeyedState(state, repo.id, toId)
    const alreadyHeld = state.repos.some(
      (one) => one.id === toId && getRepoExecutionHostId(one) === hostId
    )
    state.repos = alreadyHeld
      ? state.repos.filter((one) => one !== repo)
      : state.repos.map((one) => (one === repo ? { ...repo, id: toId } : one))
    changed = true
  }
  return { changed, unlinkedRepoIds }
}

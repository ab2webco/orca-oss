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
import { mergeWorktreeIdentity, mergeWorkspaceSessions } from './worktree-identity-merge'

export type SavedRuntimeEnvironment = { id: string; name: string }

export type HostCatalogRepo = Pick<Repo, 'id' | 'path'> & { canonicalKey: string | null }

/** One change the load-time repair makes; it names ids and hosts only, never paths, so it can be logged. */
export type PairedHostRepoRepair =
  | { kind: 'restore-local'; repoId: string; from: string; absorbedRepoId: string | null }
  | { kind: 'host-name-to-id'; repoId: string; from: string; to: ExecutionHostId }
  | { kind: 'session-name-to-id'; from: string; to: ExecutionHostId }

type WorktreeMetaHosts = Readonly<Record<string, { hostId?: string | null } | undefined>>

/**
 * Whether this computer's own discovery recorded the repo's main checkout. Lead settings and session
 * tabs are written here for paired projects too, so they say nothing about where a project runs.
 */
export function repoHasLocalCheckout(
  worktreeMeta: WorktreeMetaHosts,
  repo: Pick<Repo, 'id' | 'path'>
): boolean {
  const prefix = `${repo.id}::`
  return Object.entries(worktreeMeta).some(
    ([worktreeId, meta]) =>
      meta?.hostId === LOCAL_EXECUTION_HOST_ID &&
      worktreeId.startsWith(prefix) &&
      samePath(worktreeId.slice(prefix.length), repo.path)
  )
}

/** Records stamped with a paired host whose main checkout this computer recorded; the caller checks the disk. */
export function findLocalCheckoutCandidates(state: StoreOwnedPersistedState): Repo[] {
  return state.repos.filter(
    (repo) =>
      parseExecutionHostId(repo.executionHostId)?.kind === 'runtime' &&
      !repo.connectionId &&
      repoHasLocalCheckout(state.worktreeMeta, repo)
  )
}

const WORKTREE_KEY_PREFIX = 'worktree:'

function isLocalRepo(repo: Repo): boolean {
  return getRepoExecutionHostId(repo) === LOCAL_EXECUTION_HOST_ID
}

function samePath(a: string, b: string): boolean {
  return normalizeRuntimePathForComparison(a) === normalizeRuntimePathForComparison(b)
}

/** Moves every repo-id-keyed record from `fromId` to `toId`; the target's own entries win. */
function moveRepoKeyedState(state: StoreOwnedPersistedState, fromId: string, toId: string): void {
  const fromPrefix = `${fromId}::`
  const worktreeIds = new Set(Object.keys(state.worktreeMeta))
  for (const session of [
    state.workspaceSession,
    ...Object.values(state.workspaceSessionsByHostId ?? {})
  ]) {
    for (const key of [
      ...Object.keys(session?.tabsByWorktree ?? {}),
      ...Object.keys(session?.unifiedTabs ?? {})
    ]) {
      worktreeIds.add(
        key.startsWith(WORKTREE_KEY_PREFIX) ? key.slice(WORKTREE_KEY_PREFIX.length) : key
      )
    }
  }
  for (const worktreeId of worktreeIds) {
    if (!worktreeId.startsWith(fromPrefix)) {
      continue
    }
    mergeWorktreeIdentity(state, worktreeId, `${toId}::${worktreeId.slice(fromPrefix.length)}`)
  }
  for (const session of [
    state.workspaceSession,
    ...Object.values(state.workspaceSessionsByHostId ?? {})
  ]) {
    if (session?.activeRepoId === fromId) {
      session.activeRepoId = toId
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

function environmentIdForName(
  environments: readonly SavedRuntimeEnvironment[],
  hostId: string | null | undefined
): ExecutionHostId | null {
  const host = parseExecutionHostId(hostId)
  if (host?.kind !== 'runtime' || environments.some((one) => one.id === host.environmentId)) {
    return null
  }
  const named = environments.filter((one) => one.name === host.environmentId)
  return named.length === 1 ? toRuntimeExecutionHostId(named[0].id) : null
}

/**
 * Plans the load-time repair of records a paired host's setup stamped onto this computer's own project
 * (ORCA-1808). Only a record whose checkout the caller confirmed on this disk goes back to local; a
 * record with a local worktree record but no confirmation is left alone; a name stamp takes the id.
 */
export function planPairedHostRepoRepair(
  state: StoreOwnedPersistedState,
  environments: readonly SavedRuntimeEnvironment[],
  confirmedLocalRepoIds: ReadonlySet<string>
): PairedHostRepoRepair[] {
  const plan: PairedHostRepoRepair[] = []
  const absorbed = new Set<string>()
  for (const repo of state.repos) {
    const host = parseExecutionHostId(repo.executionHostId)
    if (host?.kind !== 'runtime' || repo.connectionId || absorbed.has(repo.id)) {
      continue
    }
    if (repoHasLocalCheckout(state.worktreeMeta, repo)) {
      if (confirmedLocalRepoIds.has(repo.id)) {
        const twin = state.repos.find(
          (one) => one !== repo && isLocalRepo(one) && samePath(one.path, repo.path)
        )
        if (twin) {
          absorbed.add(twin.id)
        }
        const from = repo.executionHostId!
        plan.push({
          kind: 'restore-local',
          repoId: repo.id,
          from,
          absorbedRepoId: twin?.id ?? null
        })
      }
      continue
    }
    const to = environmentIdForName(environments, repo.executionHostId)
    if (to) {
      plan.push({ kind: 'host-name-to-id', repoId: repo.id, from: repo.executionHostId!, to })
    }
  }
  for (const key of Object.keys(state.workspaceSessionsByHostId ?? {})) {
    const to = environmentIdForName(environments, key)
    if (to) {
      plan.push({ kind: 'session-name-to-id', from: key, to })
    }
  }
  return plan
}

export function applyPairedHostRepoRepair(
  state: StoreOwnedPersistedState,
  plan: readonly PairedHostRepoRepair[]
): void {
  for (const step of plan) {
    if (step.kind === 'session-name-to-id') {
      const sessions = state.workspaceSessionsByHostId!
      const moved = sessions[step.from as ExecutionHostId]
      const kept = sessions[step.to]
      if (!moved) {
        continue
      }
      sessions[step.to] = kept ? mergeWorkspaceSessions(kept, moved) : moved
      delete sessions[step.from as ExecutionHostId]
      continue
    }
    if (step.kind === 'restore-local' && step.absorbedRepoId) {
      moveRepoKeyedState(state, step.absorbedRepoId, step.repoId)
      state.repos = state.repos.filter((one) => one.id !== step.absorbedRepoId)
    }
    const index = state.repos.findIndex((one) => one.id === step.repoId)
    state.repos[index] = withHost(
      state.repos[index],
      step.kind === 'host-name-to-id' ? step.to : null
    )
  }
}

export function repairPairedHostRepoRecords(
  state: StoreOwnedPersistedState,
  environments: readonly SavedRuntimeEnvironment[],
  confirmedLocalRepoIds: ReadonlySet<string>
): boolean {
  const plan = planPairedHostRepoRepair(state, environments, confirmedLocalRepoIds)
  applyPairedHostRepoRepair(state, plan)
  return plan.length > 0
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
    if (repoHasLocalCheckout(state.worktreeMeta, repo)) {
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

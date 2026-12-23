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
import { mergeWorkspaceSessions } from './worktree-identity-merge'
import { moveRepoKeyedState } from './repo-keyed-state-move'
import { moveRestoredRepoSessionsToLocal } from './restored-repo-sessions'
import { holdRepoSleepingAgents, holdSleepingAgents } from './held-sleeping-agents'
import {
  nameStampsOnRuntimeRepo,
  restampRepoWorktrees,
  strayStampsOnLocalRepo
} from './repo-worktree-host-stamps'

export type SavedRuntimeEnvironment = { id: string; name: string }

export type HostCatalogRepo = Pick<Repo, 'id' | 'path'> & { canonicalKey: string | null }

/** One change the load-time repair makes; it names ids and hosts only, never paths, so it can be logged. */
export type PairedHostRepoRepair =
  | { kind: 'restore-local'; repoId: string; from: string; absorbedRepoId: string | null }
  | { kind: 'host-name-to-id'; repoId: string; from: string; to: ExecutionHostId }
  | { kind: 'session-name-to-id'; from: string; to: ExecutionHostId }
  | { kind: 'worktree-host'; repoId: string; from: string; to: ExecutionHostId }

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

/**
 * Records whose main checkout this computer recorded and that are stamped with a paired host, or are
 * local with rows still naming one; the caller checks the disk.
 */
export function findLocalCheckoutCandidates(
  state: StoreOwnedPersistedState,
  environments: readonly SavedRuntimeEnvironment[] = []
): Repo[] {
  return state.repos.filter(
    (repo) =>
      !repo.connectionId &&
      (parseExecutionHostId(repo.executionHostId)?.kind === 'runtime' ||
        (isLocalRepo(repo) && strayStampsOnLocalRepo(state, repo, environments).length > 0)) &&
      repoHasLocalCheckout(state.worktreeMeta, repo)
  )
}

function isLocalRepo(repo: Repo): boolean {
  return getRepoExecutionHostId(repo) === LOCAL_EXECUTION_HOST_ID
}

function samePath(a: string, b: string): boolean {
  return normalizeRuntimePathForComparison(a) === normalizeRuntimePathForComparison(b)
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
  const restored = new Set<string>()
  const twinOf = new Map<string, string>()
  const finalHosts = new Map<Repo, ExecutionHostId>()
  for (const repo of state.repos) {
    const host = parseExecutionHostId(repo.executionHostId)
    if (host?.kind !== 'runtime' || repo.connectionId || absorbed.has(repo.id)) {
      continue
    }
    if (repoHasLocalCheckout(state.worktreeMeta, repo)) {
      if (confirmedLocalRepoIds.has(repo.id)) {
        // Why: a record this pass restores is local by the time a later one at its path is applied.
        const twin = state.repos.find(
          (one) =>
            one !== repo &&
            !absorbed.has(one.id) &&
            (isLocalRepo(one) || restored.has(one.id)) &&
            samePath(one.path, repo.path)
        )
        if (twin) {
          absorbed.add(twin.id)
          twinOf.set(repo.id, twin.id)
        }
        restored.add(repo.id)
        finalHosts.set(repo, LOCAL_EXECUTION_HOST_ID)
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
      finalHosts.set(repo, to)
    }
  }
  plan.push(
    ...planWorktreeHostSteps(state, environments, confirmedLocalRepoIds, {
      absorbed,
      restored,
      twinOf,
      finalHosts
    })
  )
  for (const key of Object.keys(state.workspaceSessionsByHostId ?? {})) {
    const to = environmentIdForName(environments, key)
    if (to) {
      plan.push({ kind: 'session-name-to-id', from: key, to })
    }
  }
  return plan
}

/**
 * Rows of a record keep the host they were written under, so a record whose host the repair changes, or
 * an earlier start already changed, carries rows naming the old one; they follow the record's host.
 */
function planWorktreeHostSteps(
  state: StoreOwnedPersistedState,
  environments: readonly SavedRuntimeEnvironment[],
  confirmedLocalRepoIds: ReadonlySet<string>,
  pass: {
    absorbed: ReadonlySet<string>
    restored: ReadonlySet<string>
    twinOf: ReadonlyMap<string, string>
    finalHosts: ReadonlyMap<Repo, ExecutionHostId>
  }
): PairedHostRepoRepair[] {
  const hostOf = (one: Repo): ExecutionHostId =>
    pass.finalHosts.get(one) ?? getRepoExecutionHostId(one)
  const steps: PairedHostRepoRepair[] = []
  for (const repo of state.repos) {
    if (repo.connectionId || pass.absorbed.has(repo.id)) {
      continue
    }
    const hostId = hostOf(repo)
    if (hostId !== LOCAL_EXECUTION_HOST_ID) {
      if (parseExecutionHostId(hostId)?.kind === 'runtime') {
        for (const from of nameStampsOnRuntimeRepo(state, repo.id, hostId, environments)) {
          steps.push({ kind: 'worktree-host', repoId: repo.id, from, to: hostId })
        }
      }
      continue
    }
    const restoredNow = pass.restored.has(repo.id) && pass.finalHosts.has(repo)
    if (
      !restoredNow &&
      !(confirmedLocalRepoIds.has(repo.id) && repoHasLocalCheckout(state.worktreeMeta, repo))
    ) {
      continue
    }
    const twinId = pass.twinOf.get(repo.id)
    const stray = strayStampsOnLocalRepo(state, repo, environments, twinId ? [twinId] : [], hostOf)
    for (const from of stray) {
      steps.push({ kind: 'worktree-host', repoId: repo.id, from, to: LOCAL_EXECUTION_HOST_ID })
    }
  }
  return steps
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
      holdSleepingAgents(moved)
      sessions[step.to] = kept ? mergeWorkspaceSessions(kept, moved) : moved
      delete sessions[step.from as ExecutionHostId]
      continue
    }
    if (step.kind === 'worktree-host') {
      restampRepoWorktrees(state, step.repoId, step.from, step.to)
      continue
    }
    if (step.kind === 'restore-local') {
      // Why before the twin folds in: the twin's agents were already this computer's to resume.
      holdRepoSleepingAgents(state, step.repoId)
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
    if (step.kind === 'restore-local') {
      moveRestoredRepoSessionsToLocal(state, step.repoId)
    }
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
    // Why: keyed state moves by id alone, so it would fold into another host's record with that id.
    if (state.repos.some((one) => one.id === toId && getRepoExecutionHostId(one) !== hostId)) {
      unlinkedRepoIds.push(repo.id)
      continue
    }
    holdRepoSleepingAgents(state, repo.id)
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

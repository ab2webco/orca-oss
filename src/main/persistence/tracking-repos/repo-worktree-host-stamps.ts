import type { Repo } from '../../../shared/types'
import {
  getRepoExecutionHostId,
  parseExecutionHostId,
  toRuntimeExecutionHostId,
  type ExecutionHostId
} from '../../../shared/execution-host'
import type { StoreOwnedPersistedState } from '../loading-store/store-owned-state'

type Environment = { id: string; name: string }

/** A paired host under both of its spellings: the environment's id and its name. */
export function runtimeHostAliases(
  environments: readonly Environment[],
  hostId: string | null | undefined
): Set<string> {
  const aliases = new Set<string>()
  const host = parseExecutionHostId(hostId)
  if (!hostId || host?.kind !== 'runtime') {
    return aliases
  }
  aliases.add(hostId)
  for (const one of environments) {
    if (one.id === host.environmentId) {
      aliases.add(toRuntimeExecutionHostId(one.name))
    }
    if (one.name === host.environmentId) {
      aliases.add(toRuntimeExecutionHostId(one.id))
    }
  }
  return aliases
}

/** The distinct paired-host stamps on the worktree rows keyed under any of `repoIds`. */
export function runtimeStampsOnRepoWorktrees(
  worktreeMeta: StoreOwnedPersistedState['worktreeMeta'],
  repoIds: readonly string[]
): string[] {
  const prefixes = repoIds.map((id) => `${id}::`)
  const stamps = new Set<string>()
  for (const [worktreeId, meta] of Object.entries(worktreeMeta)) {
    if (
      parseExecutionHostId(meta?.hostId)?.kind === 'runtime' &&
      prefixes.some((prefix) => worktreeId.startsWith(prefix))
    ) {
      stamps.add(meta.hostId!)
    }
  }
  return [...stamps]
}

/**
 * Stamps on a local record's rows that no paired record with the same id accounts for. The worktree
 * listing refuses a whole project when one of its rows names another host, so these empty it.
 */
export function strayStampsOnLocalRepo(
  state: StoreOwnedPersistedState,
  repo: Repo,
  environments: readonly Environment[],
  extraRepoIds: readonly string[] = [],
  hostOf: (one: Repo) => string = getRepoExecutionHostId
): string[] {
  const kept = new Set<string>()
  for (const one of state.repos) {
    if (one !== repo && one.id === repo.id) {
      for (const alias of runtimeHostAliases(environments, hostOf(one))) {
        kept.add(alias)
      }
    }
  }
  return runtimeStampsOnRepoWorktrees(state.worktreeMeta, [repo.id, ...extraRepoIds]).filter(
    (stamp) => !kept.has(stamp)
  )
}

/** Name stamps on a paired record's rows that its own environment id should replace. */
export function nameStampsOnRuntimeRepo(
  state: StoreOwnedPersistedState,
  repoId: string,
  hostId: ExecutionHostId,
  environments: readonly Environment[]
): string[] {
  const aliases = runtimeHostAliases(environments, hostId)
  return runtimeStampsOnRepoWorktrees(state.worktreeMeta, [repoId]).filter(
    (stamp) => stamp !== hostId && aliases.has(stamp)
  )
}

export function restampRepoWorktrees(
  state: StoreOwnedPersistedState,
  repoId: string,
  from: string,
  to: ExecutionHostId
): void {
  const prefix = `${repoId}::`
  for (const [worktreeId, meta] of Object.entries(state.worktreeMeta)) {
    if (worktreeId.startsWith(prefix) && meta?.hostId === from) {
      state.worktreeMeta[worktreeId] = { ...meta, hostId: to }
    }
  }
}

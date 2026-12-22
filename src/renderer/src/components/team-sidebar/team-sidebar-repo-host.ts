import {
  parseExecutionHostId,
  toRuntimeExecutionHostId,
  type ExecutionHostId
} from '../../../../shared/execution-host'

export type TeamSidebarRepoHost = {
  hostId: ExecutionHostId
  /** False for a paired-host stamp that names no saved environment, by id or by name. */
  linked: boolean
}

/**
 * The host a repo counts under in a project row. Why the name: older records were stamped
 * `runtime:<environment name>`, which read as a second host beside the live `runtime:<id>` (ORCA-1808).
 */
export function teamSidebarRepoHostResolver(
  environments: readonly { id: string; name: string }[],
  catalogLoaded: boolean
): (hostId: ExecutionHostId) => TeamSidebarRepoHost {
  const ids = new Set(environments.map((environment) => environment.id))
  const idsByName = new Map<string, string[]>()
  for (const environment of environments) {
    const name = environment.name.trim()
    idsByName.set(name, [...(idsByName.get(name) ?? []), environment.id])
  }
  return (hostId) => {
    const parsed = parseExecutionHostId(hostId)
    if (parsed?.kind !== 'runtime' || ids.has(parsed.environmentId)) {
      return { hostId, linked: true }
    }
    const named = idsByName.get(parsed.environmentId.trim())
    if (named?.length === 1) {
      return { hostId: toRuntimeExecutionHostId(named[0]), linked: true }
    }
    // Why only once loaded: before the saved list arrives every paired host would read as unlinked.
    return { hostId, linked: !catalogLoaded }
  }
}

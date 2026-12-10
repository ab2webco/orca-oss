import {
  ALL_EXECUTION_HOSTS_SCOPE,
  normalizeExecutionHostId,
  type ExecutionHostId,
  type ExecutionHostScope
} from '../../../shared/execution-host'
import {
  resolveWorkspaceCreationTarget,
  type WorkspaceCreationTargetResolution
} from './project-host-workspace-target'

type ResolverInput = Parameters<typeof resolveWorkspaceCreationTarget>[0]

/** The stored setting as a host id, or null when it is unset or malformed. */
export function getDefaultWorkspaceHostId(
  settings: { defaultWorkspaceHostId?: string | null } | null | undefined
): ExecutionHostId | null {
  return normalizeExecutionHostId(settings?.defaultWorkspaceHostId ?? null)
}

/**
 * The host a new workspace leans toward: a sidebar narrowed to one host wins, since a
 * workspace made elsewhere would vanish from view; otherwise the Settings default.
 */
export function getWorkspaceCreationHostPreference(
  sidebarScope: ExecutionHostScope | null | undefined,
  defaultHostId: ExecutionHostId | null
): ExecutionHostScope {
  if (sidebarScope && sidebarScope !== ALL_EXECUTION_HOSTS_SCOPE) {
    return sidebarScope
  }
  return defaultHostId ?? ALL_EXECUTION_HOSTS_SCOPE
}

/**
 * Only the composer's active-repo or first-repo fallback yields to the Settings default:
 * a draft, an explicit repo, a task's project or host, or a one-host sidebar is a choice.
 */
export function initialTargetYieldsToDefaultHost({
  draftRepoId,
  prefersInitialRepo,
  runSeed,
  sidebarScope
}: {
  draftRepoId: string | null
  prefersInitialRepo: boolean
  runSeed: { projectId?: string | null; hostId?: string | null; projectHostSetupId?: string | null }
  sidebarScope: ExecutionHostScope | null | undefined
}): boolean {
  return (
    !draftRepoId &&
    !prefersInitialRepo &&
    !runSeed.projectId &&
    !runSeed.hostId &&
    !runSeed.projectHostSetupId &&
    (!sidebarScope || sidebarScope === ALL_EXECUTION_HOSTS_SCOPE)
  )
}

/**
 * Moves a resolved target to the same project on the default host when that project is
 * ready there. A project not set up on the default host, or a host removed from
 * Orca, keeps the original target instead of failing the composer.
 */
export function preferDefaultWorkspaceHost(
  resolution: WorkspaceCreationTargetResolution,
  input: Omit<ResolverInput, 'projectId' | 'hostId' | 'projectHostSetupId'>,
  defaultHostId: ExecutionHostId | null
): WorkspaceCreationTargetResolution {
  if (!defaultHostId || resolution.status !== 'ready') {
    return resolution
  }
  if (resolution.target.hostId === defaultHostId) {
    return resolution
  }
  const onDefaultHost = resolveWorkspaceCreationTarget({
    ...input,
    projectId: resolution.target.projectId,
    hostId: defaultHostId
  })
  return onDefaultHost.status === 'ready' ? onDefaultHost : resolution
}

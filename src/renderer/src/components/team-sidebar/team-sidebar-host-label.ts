import { useMemo } from 'react'
import { useAppStore } from '@/store'
import { teamLocalHostLabel, useTeamLocalHostName } from '@/lib/team-local-host-label'
import { hostDisplayLabel } from '@/lib/local-host-display-label'
import { getHostDisplayLabelOverrides } from '../../../../shared/host-setting-overrides'
import { LOCAL_EXECUTION_HOST_ID, type ExecutionHostId } from '../../../../shared/execution-host'
import { useSidebarHostScopeOptions } from '@/components/sidebar/use-sidebar-host-scope-options'

/** A host's name as the rest of the sidebar shows it; a paired host's id alone reads as noise. */
export function teamSidebarHostLabeler(
  registry: readonly { id: string; label: string }[],
  fallback: (hostId: ExecutionHostId) => string
): (hostId: ExecutionHostId) => string {
  const byId = new Map(registry.map((host) => [host.id, host.label]))
  return (hostId) => byId.get(hostId) ?? fallback(hostId)
}

/** Kept for the sidebar's callers; the label itself lives with every Team view's (ORCA-1783). */
export const teamSidebarLocalHostLabel = (userAgent: string): string =>
  teamLocalHostLabel(userAgent)
export const useTeamSidebarLocalHostName = useTeamLocalHostName

export function useTeamSidebarHostLabel(): (hostId: ExecutionHostId) => string {
  // Why the label as a dependency: a cached labeler kept "This computer" after a switch to Spanish.
  const localLabel = useTeamSidebarLocalHostName()
  const { hostOptions } = useSidebarHostScopeOptions()
  const settings = useAppStore((s) => s.settings)
  return useMemo(() => {
    const overrides = getHostDisplayLabelOverrides(settings)
    const labeler = teamSidebarHostLabeler(
      hostOptions,
      (hostId) => overrides.get(hostId) ?? hostDisplayLabel(hostId)
    )
    return (hostId) => (hostId === LOCAL_EXECUTION_HOST_ID ? localLabel : labeler(hostId))
  }, [hostOptions, localLabel, settings])
}

import { useMemo } from 'react'
import { useAppStore } from '@/store'
import { hostDisplayLabel } from '@/lib/local-host-display-label'
import { getHostDisplayLabelOverrides } from '../../../../shared/host-setting-overrides'
import type { ExecutionHostId } from '../../../../shared/execution-host'
import { useSidebarHostScopeOptions } from '@/components/sidebar/use-sidebar-host-scope-options'

/** A host's name as the rest of the sidebar shows it; a paired host's id alone reads as noise. */
export function teamSidebarHostLabeler(
  registry: readonly { id: string; label: string }[],
  fallback: (hostId: ExecutionHostId) => string
): (hostId: ExecutionHostId) => string {
  const byId = new Map(registry.map((host) => [host.id, host.label]))
  return (hostId) => byId.get(hostId) ?? fallback(hostId)
}

export function useTeamSidebarHostLabel(): (hostId: ExecutionHostId) => string {
  const { hostOptions } = useSidebarHostScopeOptions()
  const settings = useAppStore((s) => s.settings)
  return useMemo(() => {
    const overrides = getHostDisplayLabelOverrides(settings)
    return teamSidebarHostLabeler(
      hostOptions,
      (hostId) => overrides.get(hostId) ?? hostDisplayLabel(hostId)
    )
  }, [hostOptions, settings])
}

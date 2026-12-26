import { useMemo } from 'react'
import { useTranslation } from 'react-i18next'
import { useAppStore } from '@/store'
import { translate } from '@/i18n/i18n'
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

/**
 * This machine in Team: "This Mac" on a Mac, else "This computer". Why not the shared label: in
 * Spanish it reads "Este equipo", which beside a Team reads as "this team" (ORCA-1783).
 */
export function teamSidebarLocalHostLabel(userAgent: string): string {
  return userAgent.includes('Mac')
    ? translate('teamSidebar.host.thisMac', 'This Mac')
    : translate('teamSidebar.host.thisComputer', 'This computer')
}

const localLabelOf = (rename: string | undefined): string =>
  rename?.trim() || teamSidebarLocalHostLabel(globalThis.navigator?.userAgent ?? '')

/** This machine's name in Team: the user's rename wins over the platform's label. */
export function useTeamSidebarLocalHostName(): string {
  // Why: the label is translated, and the views that show it are memoized.
  useTranslation()
  const renamed = useAppStore(
    (s) => s.settings?.hostSettingOverrides?.[LOCAL_EXECUTION_HOST_ID]?.displayLabel
  )
  return localLabelOf(renamed)
}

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

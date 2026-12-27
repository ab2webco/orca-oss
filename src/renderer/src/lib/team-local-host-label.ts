import { useTranslation } from 'react-i18next'
import { useAppStore } from '@/store'
import { translate } from '@/i18n/i18n'
import { LOCAL_EXECUTION_HOST_ID } from '../../../shared/execution-host'

/**
 * This machine in every Team view: "This Mac" on a Mac, else "This computer". Why not the shared
 * label: in Spanish it reads "Este equipo", which beside a Team reads as "this team" (ORCA-1783).
 */
export function teamLocalHostLabel(
  userAgent: string = globalThis.navigator?.userAgent ?? ''
): string {
  return userAgent.includes('Mac')
    ? translate('teamSidebar.host.thisMac', 'This Mac')
    : translate('teamSidebar.host.thisComputer', 'This computer')
}

/** This machine's name in Team: the user's rename wins over the platform's label. */
export function useTeamLocalHostName(): string {
  // Why: the label is translated, and the views that show it are memoized.
  useTranslation()
  const renamed = useAppStore(
    (s) => s.settings?.hostSettingOverrides?.[LOCAL_EXECUTION_HOST_ID]?.displayLabel
  )
  return renamed?.trim() || teamLocalHostLabel()
}

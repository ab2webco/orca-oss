import { useAppStore } from '@/store'
import type { AppState } from '@/store/types'
import type { RuntimeClientTarget } from '@/runtime/runtime-rpc-client'
import { useTeamLocalHostName } from '@/lib/team-local-host-label'
import { hostDisplayLabel } from '@/lib/local-host-display-label'
import { getHostSettingOverride } from '../../../../shared/host-setting-overrides'
import { toRuntimeExecutionHostId } from '../../../../shared/execution-host'
import { useTeamReadTarget } from './use-team-panel-model'

/** A paired host's name as the sidebar shows it: the user's rename, else its saved name. */
function pairedHostNameOf(
  state: Partial<Pick<AppState, 'settings' | 'runtimeEnvironments'>>,
  environmentId: string
): string {
  const hostId = toRuntimeExecutionHostId(environmentId)
  return (
    getHostSettingOverride(state.settings, hostId, 'displayLabel') ??
    state.runtimeEnvironments?.find((one) => one.id === environmentId)?.name?.trim() ??
    hostDisplayLabel(hostId)
  )
}

/**
 * The name of a team's `local` host: the machine the team was read from. Why: a paired host
 * publishes its own sessions as local, and on a client that is the host, not this machine (ORCA-1833).
 */
export function teamReadHostName(
  state: Partial<Pick<AppState, 'settings' | 'runtimeEnvironments'>>,
  target: RuntimeClientTarget | null,
  localName: string
): string {
  return target?.kind === 'environment' ? pairedHostNameOf(state, target.environmentId) : localName
}

/** What a shown team's `local` host reads as: this machine's name, or the paired host's it came from. */
export function useTeamReadHostName(): string {
  const target = useTeamReadTarget()
  const localName = useTeamLocalHostName()
  return useAppStore((s) => teamReadHostName(s, target, localName))
}

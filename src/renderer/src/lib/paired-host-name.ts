import type { AppState } from '@/store/types'
import type { RuntimeClientTarget } from '@/runtime/runtime-rpc-client'
import { hostDisplayLabel } from '@/lib/local-host-display-label'
import { getHostSettingOverride } from '../../../shared/host-setting-overrides'
import { toRuntimeExecutionHostId } from '../../../shared/execution-host'

type HostNameState = Partial<Pick<AppState, 'settings' | 'runtimeEnvironments'>>

/** A paired host's name as the sidebar shows it: the user's rename, else its saved name. */
function pairedHostNameOf(state: HostNameState, environmentId: string): string {
  const hostId = toRuntimeExecutionHostId(environmentId)
  // Why ||: a blank saved name reads as the host's label, never as an empty host (review N2).
  const saved = state.runtimeEnvironments?.find((one) => one.id === environmentId)?.name?.trim()
  return (
    getHostSettingOverride(state.settings, hostId, 'displayLabel') ??
    (saved || hostDisplayLabel(hostId))
  )
}

/**
 * The name of a `local` host read from `target`: the machine that published it. Why: a paired host
 * publishes its own sessions as local, and on a client that is the host, not this machine (ORCA-1833).
 */
export function teamReadHostName(
  state: HostNameState,
  target: RuntimeClientTarget | null,
  localName: string
): string {
  return target?.kind === 'environment' ? pairedHostNameOf(state, target.environmentId) : localName
}

// ORCA-1718 stand-in: only the host name upstream's MCP tray shows; our settings are this computer's.
import { useAppStore } from '@/store/index'
import { getLocalExecutionHostLabel } from '../../../../../shared/execution-host/execution-host'
import type { RuntimeClientTarget } from '../../../../../shared/remote-runtime/host-catalog/runtime-client-target'

/** The picked host's name, or this computer's. */
export function useSettingsHostLabel(owner: RuntimeClientTarget): string {
  const environmentId = owner.kind === 'environment' ? owner.environmentId : null
  const hostName = useAppStore((state) =>
    environmentId
      ? state.runtimeEnvironments.find((entry) => entry.id === environmentId)?.name
      : null
  )
  return hostName ?? getLocalExecutionHostLabel()
}

// ORCA-1718 stand-in: upstream's Reconnect reconnects the host and reloads its projects; ours
// connects the environment and records its status, which is what our status bar shows.
import { connectRuntimeEnvironmentAndRecordStatus } from '../runtime-environment-explicit-connect'

const RECONNECT_TIMEOUT_MS = 15_000

export async function connectRuntimeHostAndReloadProjects(
  environmentId: string,
  _failureMessage?: string | null
): Promise<boolean> {
  return connectRuntimeEnvironmentAndRecordStatus(environmentId, RECONNECT_TIMEOUT_MS)
}

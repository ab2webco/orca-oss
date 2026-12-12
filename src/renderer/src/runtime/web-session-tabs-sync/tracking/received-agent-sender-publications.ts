// ORCA-1718 stand-in: our store keeps no agent sender publications, so received frames change nothing.
import type { RuntimeMobileSessionTabsResult } from '../../../../../shared/remote-runtime/session-graph/runtime-session-contracts'

// Generic because our AppState has no agentSenderPublicationsByHost to name the type by.
/** The frames' sender scopes folded in by revision; the same object when none is newer. */
export function receivedAgentSenderPublications<Publications>(
  publications: Publications,
  _host: string,
  _snapshots: readonly RuntimeMobileSessionTabsResult[]
): Publications {
  return publications
}

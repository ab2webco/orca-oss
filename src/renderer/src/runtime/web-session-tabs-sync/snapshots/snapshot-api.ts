// ORCA-1718 stand-in: upstream's snapshot projection is not ported, so a snapshot leaves the state as it is.
import type { RuntimeMobileSessionTabsResult } from '../../../../../shared/remote-runtime/session-graph/runtime-session-contracts'
import type { WebSessionTabsSnapshotApplyOptions, WebSessionTabsSyncState } from '../state'
import { applyWebSessionTabsSnapshotWithContext } from './apply-snapshot'

export function applyWebSessionTabsSnapshot(
  state: WebSessionTabsSyncState,
  snapshot: RuntimeMobileSessionTabsResult,
  environmentId: string,
  now = Date.now(),
  options?: WebSessionTabsSnapshotApplyOptions,
  _changedAgentPaneKeys?: Set<string>
): WebSessionTabsSyncState | Partial<WebSessionTabsSyncState> {
  return applyWebSessionTabsSnapshotWithContext(
    state,
    snapshot,
    environmentId,
    now,
    undefined,
    options
  )
}

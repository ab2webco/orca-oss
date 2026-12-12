// ORCA-1718 stand-in: upstream's snapshot projection is not ported, so a snapshot leaves the state as it is.
import type { RuntimeMobileSessionTabsResult } from '../../../../../shared/remote-runtime/session-graph/runtime-session-contracts'
import type {
  WebSessionTabsBatchContext,
  WebSessionTabsSnapshotApplyOptions,
  WebSessionTabsSyncState
} from '../state'

// Our paired-host tabs are mirrored by runtime/web-session-tabs-sync.ts; this copy's projection is a later port.
export function applyWebSessionTabsSnapshotWithContext(
  state: WebSessionTabsSyncState,
  _rawSnapshot: RuntimeMobileSessionTabsResult,
  _environmentId: string,
  _now = Date.now(),
  _batchContext?: WebSessionTabsBatchContext,
  _options?: WebSessionTabsSnapshotApplyOptions
): WebSessionTabsSyncState | Partial<WebSessionTabsSyncState> {
  return state
}

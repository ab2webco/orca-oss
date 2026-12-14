// ORCA-1718 stand-in: commits the patch to our store; upstream's host-status notifications are not ported.
import type { AppState } from '../../../store/types'
import { useAppStore } from '../../../store/index'
import type { RuntimeMobileSessionTabsResult } from '../../../../../shared/remote-runtime/session-graph/runtime-session-contracts'
import type { WebSessionTabsSyncState } from '../state'

export type HostSessionMirrorSettle = () => void

export type HostSessionMirrorPatchFrame = {
  source?: RuntimeMobileSessionTabsResult
  environmentId: string
  worktreeId: string
  decision: { readonly apply: boolean; readonly settlesHostMirror: boolean }
  expectedEnvironmentConnectionGeneration?: number
  expectedEnvironmentPairingRevision?: number
  expectedTrackingGeneration?: number
}

export type HostSessionMirrorPatchVerdict = {
  frames: readonly HostSessionMirrorPatchFrame[]
  fullInventory?: {
    environmentId: string
    publishedSnapshotCount: number
    authoritative?: boolean
    expectedEnvironmentConnectionGeneration?: number
    expectedEnvironmentPairingRevision?: number
    expectedTrackingGeneration?: number
  }
}

/** Commit a reconciliation patch and return a receipt for its host evidence. */
export function applyWebSessionTabsStorePatch(
  buildPatch: (
    state: AppState,
    changedAgentPaneKeys: Set<string>
  ) => WebSessionTabsSyncState | Partial<WebSessionTabsSyncState>,
  _hostMirrorVerdict: HostSessionMirrorPatchVerdict,
  _agentStatusSnapshots?:
    | RuntimeMobileSessionTabsResult
    | readonly RuntimeMobileSessionTabsResult[],
  _allowCompletionNotification = false,
  _affectedWorkspaces?: readonly string[]
): HostSessionMirrorSettle {
  const changedAgentPaneKeys = new Set<string>()
  useAppStore.setState((state) => buildPatch(state, changedAgentPaneKeys))
  return () => {}
}

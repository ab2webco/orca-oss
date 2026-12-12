// ORCA-1718 stand-in: re-lists a paired host's tabs through our runtime/web-runtime-session mirror.
import { useAppStore } from '../../../store/index'
import { refreshWebRuntimeSessionTabsSnapshot as refreshOurWebRuntimeSessionTabsSnapshot } from '../../web-runtime-session'
import type { WebSessionTabsSnapshotApplyOptions } from '../state'

type SnapshotRefreshOptions = {
  expectedEnvironmentPairingRevision?: number
  acceptCurrentSnapshot?: boolean
  confirmAgentSessionHandoff?: {
    provisionalTabId: string
    hostTabId: string
    hostTerminalHandle: string
  }
  afterCurrentInFlight?: boolean
  reconcileBrowserPage?: WebSessionTabsSnapshotApplyOptions['reconcileBrowserPage']
  errorMode?: 'warn' | 'throw'
  isCurrent?(): boolean
}

const RUNTIME_WORKTREE_RECOVERY_REFRESH_DELAYS_MS = [250, 500, 1_000, 2_000, 4_000] as const
const pendingRuntimeWorktreeRecoveryRefreshes = new Map<string, symbol>()

/**
 * The pairing revision is not forwarded: callers capture it from the ported revision registry,
 * which our build does not feed, so ours would refuse every re-list. Ours captures its own.
 */
export async function refreshWebRuntimeSessionTabsSnapshot(
  environmentId: string,
  worktreeId: string,
  options: SnapshotRefreshOptions = {}
): Promise<void> {
  if (options.isCurrent && !options.isCurrent()) {
    return
  }
  await refreshOurWebRuntimeSessionTabsSnapshot(environmentId, worktreeId, {
    ...(options.acceptCurrentSnapshot !== undefined
      ? { acceptCurrentSnapshot: options.acceptCurrentSnapshot }
      : {}),
    ...(options.confirmAgentSessionHandoff
      ? { confirmAgentSessionHandoff: options.confirmAgentSessionHandoff }
      : {}),
    ...(options.afterCurrentInFlight !== undefined
      ? { afterCurrentInFlight: options.afterCurrentInFlight }
      : {}),
    ...(options.errorMode ? { errorMode: options.errorMode } : {})
  })
}

export function scheduleRuntimeWorktreeRecoveryRefresh(
  environmentId: string,
  worktreeId: string,
  _expectedEnvironmentPairingRevision?: number
): void {
  if ((useAppStore.getState().tabsByWorktree[worktreeId] ?? []).length > 0) {
    return
  }
  const key = `${environmentId}\0${worktreeId}`
  const token = Symbol(key)
  pendingRuntimeWorktreeRecoveryRefreshes.set(key, token)
  void (async () => {
    try {
      for (const delayMs of RUNTIME_WORKTREE_RECOVERY_REFRESH_DELAYS_MS) {
        await new Promise<void>((resolve) => setTimeout(resolve, delayMs))
        if (pendingRuntimeWorktreeRecoveryRefreshes.get(key) !== token) {
          return
        }
        await refreshWebRuntimeSessionTabsSnapshot(environmentId, worktreeId)
        if ((useAppStore.getState().tabsByWorktree[worktreeId] ?? []).length > 0) {
          return
        }
      }
    } finally {
      if (pendingRuntimeWorktreeRecoveryRefreshes.get(key) === token) {
        pendingRuntimeWorktreeRecoveryRefreshes.delete(key)
      }
    }
  })()
}

// ORCA-1718 stand-in: our build opens remote links in a paired server's browser only, never through an SSH host's.
import { canOpenWorkspaceBrowserTabOnRuntime as canOpenOurRuntimeBrowserTab } from '@/lib/workspace-browser-tab-open'
import type { ClientCreationActionAvailability } from '../../workspace/creation/surface-policy/client-creation-action-policy'
import type { resolveWorktreeOperationRoute } from '../../workspace/ownership/worktree-operation-route'
import type { AppState } from '@/store/types'
import type { HttpLinkSourceOwner } from '../navigation/http-link-routing'

export function canOpenWorkspaceBrowserTabOnRuntime(
  state: AppState,
  workspaceId: string,
  expectedRuntimeEnvironmentId: string,
  _allowSshDeviceBrowser = false
): boolean {
  return canOpenOurRuntimeBrowserTab(state, workspaceId, expectedRuntimeEnvironmentId)
}

// Why always false: our in-app browser has no SSH-routed pages, so an SSH link opens in the system browser.
export function isExpectedSshBrowserRoute(
  _state: AppState,
  _availability: ClientCreationActionAvailability,
  _route: ReturnType<typeof resolveWorktreeOperationRoute>,
  _workspaceId: string,
  _expectedSshConnectionId: string,
  _allowClientBrowserFallback = false
): boolean {
  return false
}

/** Whether a runtime- or SSH-owned link can open in a workspace browser tab. */
export function canOpenRemoteLinkInWorkspaceBrowser(
  state: AppState,
  workspaceId: string,
  owner: HttpLinkSourceOwner
): boolean {
  return (
    owner.kind === 'runtime' &&
    canOpenWorkspaceBrowserTabOnRuntime(state, workspaceId, owner.runtimeEnvironmentId)
  )
}

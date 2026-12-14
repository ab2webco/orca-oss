// ORCA-1718 stand-in: our browser palette already activates a page, so the chat's page button uses it.
import { activateBrowserPagePaletteResult as activateOurBrowserPage } from '@/lib/browser-page-palette-activation'
import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'

export type BrowserPagePaletteActivationFailure =
  | 'missing-page'
  | 'missing-tab'
  | 'missing-worktree'

export type BrowserPageFocusTarget = 'address-bar' | 'webview'

export type BrowserPagePaletteActivationResult =
  | { status: 'activated'; pageId: string; focusTarget: BrowserPageFocusTarget }
  | { status: 'blocked' }
  | { status: 'failed'; reason: BrowserPagePaletteActivationFailure }

export type BrowserPagePaletteActivationTarget = {
  executionHostId?: ExecutionHostId
  pageId: string
  workspaceId: string
  worktreeId: string
}

export function activateBrowserPagePaletteResult(
  target: BrowserPagePaletteActivationTarget
): BrowserPagePaletteActivationResult {
  return activateOurBrowserPage(target)
}

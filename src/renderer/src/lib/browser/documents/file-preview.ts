// ORCA-1718 stand-in: our file preview already opens workspace HTML files in Orca's browser.
import { openFileInBrowserTab as openOurFileInBrowserTab } from '@/lib/file-preview'
import type { ExecutionHostId } from '../../../../../shared/execution-host/execution-host'
import type { BrowserLinkOpenContext } from '../navigation/http-link-destinations'

export {
  canPreviewLanguage,
  canShowWorkspaceFileBrowserAction,
  useWorkspaceFileBrowserActionPredicate,
  type PreviewableLanguage
} from '@/lib/file-preview'

export type WorkspaceFilePreviewPlan =
  | { status: 'browser-tab'; url: string; title: string }
  | { status: 'doc-preview' }
  | { status: 'unsupported'; message: string; reason: 'no-channel' }

export type FileBrowserLinkTarget = {
  filePath: string
  worktreeId: string
  fileExecutionHostId?: ExecutionHostId
  placementWorkspaceId?: string
}

export type BrowserOpenOutcome =
  | { status: 'opened' }
  | { status: 'refused' | 'unsupported' | 'superseded' }
  | { status: 'failed'; cause?: 'client-create-rejected' }

export function openFileInBrowserTab(
  params: FileBrowserLinkTarget & {
    targetGroupId?: string
    clientLocal?: boolean
    linkContext?: BrowserLinkOpenContext
    onLinkOutcome?: (outcome: BrowserOpenOutcome) => void
  }
): WorkspaceFilePreviewPlan {
  const target = openOurFileInBrowserTab({
    filePath: params.filePath,
    worktreeId: params.worktreeId
  })
  if (target.status === 'unsupported') {
    params.onLinkOutcome?.({ status: 'unsupported' })
    return { status: 'unsupported', message: target.message, reason: 'no-channel' }
  }
  params.onLinkOutcome?.({ status: 'opened' })
  return { status: 'browser-tab', url: target.url, title: target.title }
}

// ORCA-1718 stand-in: opens a chat file link the way our terminal file links open (editor, browser or OS app).
import { detectLanguage } from '@/lib/language-detect'
import { openFileInBrowserTab } from '@/lib/file-preview'
import { isPathInsideWorktree, toWorktreeRelativePath } from '@/lib/terminal-links'
import { beginLinkOpenRequest } from '@/lib/links/link-open-request'
import { activateAndRevealWorktree } from '@/lib/worktree-activation'
import { httpLinkDirectClickDestination } from '@/lib/browser/navigation/http-link-destinations'
import type { HttpLinkDestination } from '@/lib/browser/navigation/http-link-destinations'
import { isMissingRuntimePathError } from '@/runtime/files/metadata/runtime-file-metadata-client'
import { statRuntimePath } from '@/runtime/runtime-file-client'
import { resolveKnownWorktreeRootPathLink } from '@/components/terminal-pane/terminal-worktree-path-link'
import { useAppStore } from '@/store'
import {
  getTerminalFileContext,
  mapTerminalFilePath,
  shouldOpenTerminalFileWithSystemDefault,
  terminalLinkWslDistro,
  toOurFileContext
} from '../../host-files/terminal-file-path-mapping'
import { isHtmlFilePath, localHtmlFileDestinations } from './local-html-file-destinations'
import type { ExplicitFileOpenDestination, FileOpenFailure } from './terminal-file-open-failure'

/** How openDetectedFilePath opens one detected path: its owner, gesture and destination. */
export type TerminalFileOpenDeps = {
  worktreeId: string
  worktreePath: string
  runtimeEnvironmentId?: string | null
  wslDistro?: string | null
  /** Shift+modifier: the OS default app, or the other link-routing browser for a local HTML file. */
  openWithSystemDefault?: boolean
  /** Only saves a copy; our build has no download route, so it reports the file unavailable. */
  downloadOnly?: boolean
  /** Where a local HTML file opens, chosen from its popover; otherwise link routing decides. */
  browserDestination?: HttpLinkDestination
  terminalHandle?: string | null
  hostFileOnly?: boolean
  /** Reports a path that could not be verified before opening; skipped once a later open supersedes it. */
  onOpenFailure?: (failure: FileOpenFailure) => void
  sourceTabId?: string | null
  /** Our tabs have no source-group placement, so these open like a plain link. */
  openInSourceGroup?: boolean
  openInSourceGroupSurface?: 'internal' | 'browser'
  /** An explicit open button's destination: skips link routing and never falls back silently. */
  explicitDestination?: ExplicitFileOpenDestination
  /** An explicit 'orca-browser' open that showed no page. */
  onBrowserOpenFailure?: () => void
}

let pendingRevealFrameIds: number[] = []

function scheduleEditorReveal(callback: () => void): void {
  for (const frameId of pendingRevealFrameIds) {
    cancelAnimationFrame(frameId)
  }
  // Why two frames: the editor mounts on the first, and only then can take the reveal.
  const first = requestAnimationFrame(() => {
    const second = requestAnimationFrame(() => {
      pendingRevealFrameIds = []
      callback()
    })
    pendingRevealFrameIds = [second]
  })
  pendingRevealFrameIds = [first]
}

function openInEditor(
  filePath: string,
  line: number | null,
  column: number | null,
  deps: TerminalFileOpenDeps,
  connectionId: string | undefined,
  isCurrentRequest: () => boolean
): void {
  const { worktreeId, worktreePath, runtimeEnvironmentId } = deps
  let relativePath = filePath
  if (worktreePath && isPathInsideWorktree(filePath, worktreePath)) {
    const maybeRelative = toWorktreeRelativePath(filePath, worktreePath)
    if (maybeRelative) {
      relativePath = maybeRelative
    }
  }
  if (worktreeId) {
    activateAndRevealWorktree(worktreeId)
  }
  const store = useAppStore.getState()
  const language = detectLanguage(filePath)
  store.openFile(
    {
      filePath,
      relativePath,
      worktreeId: worktreeId || '',
      language,
      mode: 'edit',
      runtimeEnvironmentId,
      // Why: absolute SSH paths outside the worktree otherwise look like client-local files on restore.
      ...(relativePath === filePath && !runtimeEnvironmentId?.trim() && connectionId
        ? { externalSshTargetId: connectionId }
        : {})
    },
    { forceContentReload: true }
  )
  const opened = useAppStore.getState()
  const fileId = opened.activeFileIdByWorktree[worktreeId] ?? filePath
  if (line === null) {
    if (deps.explicitDestination === 'markdown-preview' && language === 'markdown') {
      opened.setMarkdownViewMode(fileId, 'preview')
    }
    return
  }
  if (language === 'markdown') {
    // Why: rich Markdown has no line-based reveal consumer; line links must mount the source view.
    opened.setMarkdownViewMode(fileId, 'source')
  }
  opened.setPendingEditorReveal(null)
  scheduleEditorReveal(() => {
    if (isCurrentRequest()) {
      useAppStore.getState().setPendingEditorReveal({
        filePath,
        fileId,
        line,
        column: column ?? 1,
        matchLength: 0
      })
    }
  })
}

/** Opens an HTML file in Orca's browser through our file preview; false when it cannot show here. */
function openHtmlInOrcaBrowser(filePath: string, worktreeId: string): boolean {
  if (worktreeId) {
    activateAndRevealWorktree(worktreeId)
  }
  return openFileInBrowserTab({ filePath, worktreeId }).status === 'ready'
}

export function openDetectedFilePath(
  filePath: string,
  line: number | null,
  column: number | null,
  deps: TerminalFileOpenDeps
): void {
  const { runtimeEnvironmentId, worktreeId, worktreePath } = deps
  const openWithSystemDefault = deps.openWithSystemDefault === true
  const mappedFilePath = mapTerminalFilePath(
    filePath,
    worktreePath,
    terminalLinkWslDistro(deps.wslDistro, runtimeEnvironmentId)
  )
  const isCurrentRequest = beginLinkOpenRequest()
  const explicitBrowser = deps.explicitDestination === 'orca-browser'
  const explicitEditor =
    deps.explicitDestination === 'editor' || deps.explicitDestination === 'markdown-preview'
  const reportFailure = (failure: FileOpenFailure): void => {
    if (isCurrentRequest()) {
      deps.onOpenFailure?.(failure)
    }
  }
  if (deps.downloadOnly) {
    reportFailure({ verdict: 'unavailable' })
    return
  }

  void (async () => {
    const fileContext = getTerminalFileContext(worktreeId, worktreePath, runtimeEnvironmentId)
    const canOpenWithSystemDefault = shouldOpenTerminalFileWithSystemDefault(fileContext)
    if (!openWithSystemDefault && !deps.explicitDestination) {
      const worktreeRootLink = resolveKnownWorktreeRootPathLink(mappedFilePath)
      if (worktreeRootLink) {
        // Why: root workspace switching works for SSH/runtime paths without a stat, and coalesces clicks.
        await Promise.resolve()
        if (isCurrentRequest()) {
          activateAndRevealWorktree(worktreeRootLink.id)
        }
        return
      }
    }

    let statResult: { isDirectory: boolean }
    try {
      // Why: remote paths need no local auth; the relay/runtime is the security boundary.
      if (canOpenWithSystemDefault) {
        await window.api.fs.authorizeExternalPath({ targetPath: mappedFilePath })
      }
      statResult = await statRuntimePath(toOurFileContext(fileContext), mappedFilePath)
    } catch (error) {
      // Why: loss of contact with the host is not evidence the file is gone.
      reportFailure({
        verdict: isMissingRuntimePathError(error) ? 'missing' : 'unverifiable',
        error
      })
      return
    }
    if (!isCurrentRequest()) {
      return
    }

    const isHtml = isHtmlFilePath(mappedFilePath) && !statResult.isDirectory
    const pageDestination =
      canOpenWithSystemDefault && isHtml && !explicitEditor
        ? explicitBrowser
          ? 'orca'
          : (deps.browserDestination ??
            httpLinkDirectClickDestination(localHtmlFileDestinations(), openWithSystemDefault))
        : null
    const opensWithSystemDefault = pageDestination
      ? pageDestination === 'system'
      : openWithSystemDefault && !explicitBrowser
    if (opensWithSystemDefault && canOpenWithSystemDefault && !statResult.isDirectory) {
      if (await window.api.shell.openFilePath(mappedFilePath)) {
        return
      }
    }

    if (statResult.isDirectory) {
      // Why: our editor opens files only; a folder opens with the OS where this computer can reach it.
      if (!canOpenWithSystemDefault || !(await window.api.shell.openFilePath(mappedFilePath))) {
        reportFailure({ verdict: 'unavailable' })
      }
      return
    }

    // Local HTML renders in Orca's browser, also when the OS default app could not launch it.
    if (isHtml && !explicitEditor && (canOpenWithSystemDefault || explicitBrowser)) {
      if (openHtmlInOrcaBrowser(mappedFilePath, worktreeId)) {
        return
      }
    }
    if (explicitBrowser) {
      // The action promised the Orca Browser; opening the editor instead would hide that it failed.
      if (isCurrentRequest()) {
        deps.onBrowserOpenFailure?.()
      }
      return
    }
    openInEditor(
      mappedFilePath,
      line,
      column,
      deps,
      fileContext.target.kind === 'local' ? fileContext.connectionId : undefined,
      isCurrentRequest
    )
  })()
}

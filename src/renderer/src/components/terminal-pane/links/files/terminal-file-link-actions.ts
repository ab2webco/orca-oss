// ORCA-1718 stand-in: the file-link menu offers what our terminal's does (open, default app, HTML browsers).
import { buildHttpLinkActions } from '@/lib/browser/navigation/http-link-destinations'
import type { HttpLinkSourceOwner } from '@/lib/browser/navigation/http-link-routing'
import { resolveKnownWorktreeRootPathLink } from '@/components/terminal-pane/terminal-worktree-path-link'
import type { LinkActionRequest } from '@/components/link-actions/link-action-request'
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'
import { openDetectedFilePath } from './terminal-file-open-routing'
import {
  getTerminalFileContext,
  mapTerminalFilePath,
  shouldOpenTerminalFileWithSystemDefault,
  terminalLinkWslDistro
} from '../../host-files/terminal-file-path-mapping'
import { isHtmlFilePath, localHtmlFileDestinations } from './local-html-file-destinations'
import type { FileOpenFailure } from './terminal-file-open-failure'

export type TerminalFileLinkActionDeps = {
  worktreeId: string
  worktreePath: string
  runtimeEnvironmentId?: string | null
  wslDistro?: string | null
  /** The paired-server terminal that printed the link; lets its host grant a file outside workspaces. */
  terminalHandle?: string | null
  /** Chat files belong to their host even when this computer has the same path. */
  hostFileOnly?: boolean
  onOpenFailure?: (failure: FileOpenFailure) => void
  /** The tab that owns the link; editor opens place themselves relative to its group. */
  sourceTabId?: string | null
  /** Chat menus leave out "Open in new tab"; Open file already places the file beside the chat. */
  omitOpenInNewTab?: boolean
}

export type FileLinkActions = Pick<
  LinkActionRequest,
  'destination' | 'kind' | 'primary' | 'alternate' | 'secondaryActions'
>

/** The file-link popover's rows; download, reveal and "Open in new tab" stay out because our build has none. */
export function buildFileLinkActions(
  filePath: string,
  line: number | null,
  column: number | null,
  deps: TerminalFileLinkActionDeps,
  _sourceOwner: HttpLinkSourceOwner | undefined,
  t: Translate = translate,
  options?: { directoryHint?: boolean }
): FileLinkActions {
  const mappedPath = mapTerminalFilePath(
    filePath,
    deps.worktreePath,
    terminalLinkWslDistro(deps.wslDistro, deps.runtimeEnvironmentId)
  )
  const fileContext = getTerminalFileContext(
    deps.worktreeId,
    deps.worktreePath,
    deps.runtimeEnvironmentId
  )
  const worktreeRoot = resolveKnownWorktreeRootPathLink(mappedPath)
  const canOpenWithSystemDefault = shouldOpenTerminalFileWithSystemDefault(fileContext)
  // Hover is synchronous: avoid a stat per link, so only a trailing separator marks a folder.
  const looksLikeFolder = options?.directoryHint === true || /[/\\]$/.test(mappedPath)
  const isMac = navigator.userAgent.includes('Mac')
  const openWithDefault = (): void =>
    openDetectedFilePath(filePath, line, column, { ...deps, openWithSystemDefault: true })

  // Why only local: the OS can launch only files on this computer, and we have no download route.
  const systemDefaultRow = !canOpenWithSystemDefault
    ? null
    : worktreeRoot
      ? {
          label: isMac
            ? t(
                'auto.components.terminal.pane.TerminalLinkActionPopover.openInFinder',
                'Open in Finder'
              )
            : t(
                'auto.components.terminal.pane.TerminalLinkActionPopover.openFolder',
                'Open folder'
              ),
          run: openWithDefault
        }
      : looksLikeFolder
        ? null
        : {
            label: t(
              'auto.components.terminal.pane.TerminalLinkActionPopover.openWithDefaultApp',
              'Open with default app'
            ),
            run: openWithDefault
          }
  const rows =
    !worktreeRoot && canOpenWithSystemDefault && isHtmlFilePath(mappedPath)
      ? buildHttpLinkActions(
          localHtmlFileDestinations(),
          (browserDestination) =>
            openDetectedFilePath(filePath, line, column, { ...deps, browserDestination }),
          undefined,
          t
        )
      : {
          primary: {
            label: worktreeRoot
              ? t(
                  'auto.components.terminal.pane.TerminalLinkActionPopover.switchWorkspace',
                  'Switch workspace'
                )
              : looksLikeFolder
                ? t(
                    'auto.components.terminal.pane.TerminalLinkActionPopover.openFolder',
                    'Open folder'
                  )
                : t(
                    'auto.components.terminal.pane.TerminalLinkActionPopover.openFile',
                    'Open file'
                  ),
            run: () => openDetectedFilePath(filePath, line, column, deps)
          },
          ...(systemDefaultRow ? { alternate: systemDefaultRow } : {})
        }
  return {
    destination: mappedPath,
    kind: worktreeRoot ? 'workspace' : 'file',
    ...rows
  }
}

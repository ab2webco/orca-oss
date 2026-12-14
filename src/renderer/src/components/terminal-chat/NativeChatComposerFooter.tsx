import { Folder, Monitor } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { useAppStore } from '@/store'
import { findWorktreeById } from '@/store/slices/worktree-helpers'
import { translate } from '@/i18n/i18n'
import { getRepoExecutionHostId } from '../../../../shared/execution-host'
import { hostDisplayLabel } from '@/lib/local-host-display-label'
import {
  isNativeChatComposerFooterEmpty,
  nativeChatComposerFooterModel
} from './native-chat-composer-footer'
import { useNativeChatPaneStatusLine } from './native-chat-pane-status-line-store'
import { FooterTip, NativeChatComposerFooterMeters } from './NativeChatComposerFooterMeters'

type HostAndFolder = { hostLabel: string | null; folderPath: string | null }

function useTabHostAndFolder(terminalTabId: string): HostAndFolder {
  return useAppStore(
    useShallow((s): HostAndFolder => {
      for (const [worktreeId, tabs] of Object.entries(s.tabsByWorktree)) {
        if (!tabs.some((tab) => tab.id === terminalTabId)) {
          continue
        }
        const worktree = findWorktreeById(s.worktreesByRepo, worktreeId)
        const repo = worktree ? s.repos.find((entry) => entry.id === worktree.repoId) : undefined
        return {
          hostLabel: repo ? hostDisplayLabel(getRepoExecutionHostId(repo)) : null,
          folderPath: worktree?.path ?? null
        }
      }
      return { hostLabel: null, folderPath: null }
    })
  )
}

/** One row under the chat input: machine and folder chips, context meter, account, 5h/7d quota (ORCA-1687). */
export function NativeChatComposerFooter({
  terminalTabId,
  paneKey
}: {
  terminalTabId: string
  paneKey: string
}): React.JSX.Element | null {
  const { hostLabel, folderPath: tabFolderPath } = useTabHostAndFolder(terminalTabId)
  // Why: upstream's details row under the composer already shows the folder when it is on.
  const detailsShown = useAppStore((s) => s.settings?.nativeChatComposerDetails === true)
  const folderPath = detailsShown ? null : tabFolderPath
  const live = useNativeChatPaneStatusLine(paneKey)
  const accountLabel = useAppStore((s) =>
    live?.accountId
      ? (s.claudeAccountRoster.accounts.find((account) => account.id === live.accountId)?.email ??
        null)
      : null
  )
  const model = nativeChatComposerFooterModel({ hostLabel, folderPath, live, accountLabel })
  // Why: with details on, the details row carries the machine, folder and meters in one row.
  if (detailsShown || isNativeChatComposerFooterEmpty(model)) {
    return null
  }
  // Why: labels drop to icons in a narrow chat so the row never wraps.
  const label = 'hidden truncate @[26rem]/footer:inline'
  return (
    // Same gutter and max width as the docked composer, so the row never runs past it.
    <div
      className="@container shrink-0 bg-chat-pane"
      // The gutter's width reads this var, which upstream sets only on its composer field.
      style={{ '--composer-atomic-width': 'calc(var(--spacing) * 10)' } as React.CSSProperties}
    >
      <div className="native-chat-composer-gutter -mt-3 pb-2">
        <div className="@container/footer mx-auto min-w-0 max-w-(--chat-content-max-width)">
          <div
            data-native-chat-composer-footer=""
            className="flex h-5 min-w-0 items-center gap-2 overflow-hidden @[20rem]/footer:gap-3 whitespace-nowrap px-1 text-[11px] text-muted-foreground tabular-nums"
          >
            {model.hostLabel ? (
              <FooterTip
                tip={translate(
                  'components.native-chat.composer.footer.machine',
                  'Machine: {{name}}',
                  {
                    name: model.hostLabel
                  }
                )}
              >
                <Monitor className="size-3 shrink-0" aria-hidden />
                <span className={`${label} max-w-[10rem]`}>{model.hostLabel}</span>
              </FooterTip>
            ) : null}
            {model.folderName ? (
              <FooterTip tip={model.folderPath ?? model.folderName}>
                <Folder className="size-3 shrink-0" aria-hidden />
                <span className={`${label} max-w-[10rem]`}>{model.folderName}</span>
              </FooterTip>
            ) : null}
            <span className="ml-auto" />
            <NativeChatComposerFooterMeters paneKey={paneKey} />
          </div>
        </div>
      </div>
    </div>
  )
}

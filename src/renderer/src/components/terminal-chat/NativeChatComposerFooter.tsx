import type { ReactNode } from 'react'
import { Folder, Monitor } from 'lucide-react'
import { useShallow } from 'zustand/react/shallow'
import { useAppStore } from '@/store'
import { findWorktreeById } from '@/store/slices/worktree-helpers'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { translate } from '@/i18n/i18n'
import { barColor } from '../status-bar/tooltip'
import { getRepoExecutionHostId } from '../../../../shared/execution-host'
import { hostDisplayLabel } from '@/lib/local-host-display-label'
import {
  isNativeChatComposerFooterEmpty,
  nativeChatComposerFooterModel
} from './native-chat-composer-footer'
import { useNativeChatPaneStatusLine } from './native-chat-pane-status-line-store'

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

function FooterTip({ tip, children }: { tip: string; children: ReactNode }): React.JSX.Element {
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <span className="inline-flex min-w-0 items-center gap-1" aria-label={tip} tabIndex={0}>
          {children}
        </span>
      </TooltipTrigger>
      <TooltipContent side="top" sideOffset={4}>
        {tip}
      </TooltipContent>
    </Tooltip>
  )
}

// Why: the status bar's barColor; its bg-muted track vanishes on the white chat page.
function Meter({ percent, width }: { percent: number; width: string }): React.JSX.Element {
  return (
    <span className={`h-1 ${width} shrink-0 overflow-hidden rounded-full bg-muted-foreground/20`}>
      <span
        data-native-chat-footer-meter-fill=""
        className={`block h-full rounded-full ${barColor(percent)}`}
        style={{ width: `${percent}%` }}
      />
    </span>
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
  if (isNativeChatComposerFooterEmpty(model)) {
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
            {model.contextPercent !== null ? (
              <FooterTip
                tip={translate(
                  'components.native-chat.composer.footer.context',
                  'Context used: {{percent}}%',
                  { percent: model.contextPercent }
                )}
              >
                <span className="hidden @[20rem]/footer:inline">
                  {translate('components.native-chat.composer.footer.contextShort', 'ctx')}
                </span>
                <Meter percent={model.contextPercent} width="w-6" />
                <span>{model.contextPercent}%</span>
              </FooterTip>
            ) : null}
            {model.quota.length > 0 ? (
              <FooterTip
                tip={model.quota
                  .map((window) =>
                    window.key === '5h'
                      ? translate(
                          'components.native-chat.composer.footer.fiveHour',
                          '5-hour limit: {{percent}}% used',
                          { percent: window.percent }
                        )
                      : translate(
                          'components.native-chat.composer.footer.sevenDay',
                          '7-day limit: {{percent}}% used',
                          { percent: window.percent }
                        )
                  )
                  .join(' · ')}
              >
                {model.quota.map((window) => (
                  <span
                    key={window.key}
                    className="hidden items-center gap-1 @[15rem]/footer:inline-flex"
                  >
                    <span className="hidden @[20rem]/footer:inline">{window.key}</span>
                    <Meter percent={window.percent} width="w-4" />
                  </span>
                ))}
              </FooterTip>
            ) : null}
            {model.account ? (
              <FooterTip tip={model.account.email}>
                <span
                  data-native-chat-footer-account=""
                  className="flex size-4 shrink-0 items-center justify-center rounded-full bg-muted-foreground/20 text-[8px] font-medium text-foreground"
                >
                  {model.account.initials}
                </span>
              </FooterTip>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  )
}

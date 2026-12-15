import type { ReactNode } from 'react'
import { useAppStore } from '@/store'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { translate } from '@/i18n/i18n'
import { barColor } from '../status-bar/tooltip'
import { nativeChatComposerFooterModel } from './native-chat-composer-footer'
import { useNativeChatPaneStatusLine } from './native-chat-pane-status-line-store'

export function FooterTip({
  tip,
  children
}: {
  tip: string
  children: ReactNode
}): React.JSX.Element {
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

/** Context meter, 5h/7d quota and account avatar; the end of the details row, or of the footer line when details are off. */
export function NativeChatComposerFooterMeters({
  paneKey
}: {
  paneKey: string
}): React.JSX.Element | null {
  const live = useNativeChatPaneStatusLine(paneKey)
  const accountLabel = useAppStore((s) =>
    live?.accountId
      ? (s.claudeAccountRoster.accounts.find((account) => account.id === live.accountId)?.email ??
        null)
      : null
  )
  const model = nativeChatComposerFooterModel({
    hostLabel: null,
    folderPath: null,
    live,
    accountLabel
  })
  if (model.contextPercent === null && model.quota.length === 0 && !model.account) {
    return null
  }
  return (
    <span
      data-native-chat-footer-meters=""
      className="ml-auto flex shrink-0 items-center gap-2 whitespace-nowrap text-2xs font-medium text-chat-foreground-faint tabular-nums [text-box:trim-both_cap_alphabetic]"
    >
      {model.contextPercent !== null ? (
        <FooterTip
          tip={translate(
            'components.native-chat.composer.footer.context',
            'Context used: {{percent}}%',
            { percent: model.contextPercent }
          )}
        >
          <span className="hidden @[20rem]:inline">
            {translate('components.native-chat.composer.footer.contextShort', 'ctx')}
          </span>
          <Meter percent={model.contextPercent} width="w-6" />
          <span className="hidden @[12rem]:inline">{model.contextPercent}%</span>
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
            <span key={window.key} className="inline-flex items-center gap-1">
              <span className="hidden @[20rem]:inline">{window.key}</span>
              <Meter percent={window.percent} width="w-4" />
            </span>
          ))}
        </FooterTip>
      ) : null}
      {model.account ? (
        <FooterTip tip={model.account.email}>
          <span
            data-native-chat-footer-account=""
            className="flex size-3 shrink-0 items-center justify-center rounded-full bg-muted-foreground/20 text-[6px] font-normal leading-none text-chat-foreground-faint"
          >
            {model.account.initials}
          </span>
        </FooterTip>
      ) : null}
    </span>
  )
}

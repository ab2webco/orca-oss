import { ListChecks, SquareTerminal, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { translate } from '@/i18n/i18n'
import { NativeChatTuiPanelRow } from './NativeChatTuiPanelCard'
import type { NativeChatTuiPanelControl } from './use-native-chat-tui-panel'

/**
 * Any other Claude Code menu the pane waits on (`/model`, `/config`, `/permissions` …): its text and
 * rows, with Close and the terminal for what the chat cannot drive, so it never waits unseen (ORCA-1708).
 */
export function NativeChatTuiMenuCard({
  control,
  onSwitchToTerminal
}: {
  control: NativeChatTuiPanelControl
  onSwitchToTerminal?: () => void
}): React.JSX.Element {
  const { panel, busy } = control
  const moreLabel = (count: number): string =>
    translate('components.native-chat.tuiPanel.showMore', 'Show {{count}} more', { count })
  return (
    <div className="shrink-0 bg-background" data-testid="native-chat-tui-menu">
      <div className="mx-auto w-full max-w-4xl px-3 pt-2 pb-1 sm:px-4">
        <div className="flex w-full flex-col gap-2 rounded-lg border border-input bg-card px-4 py-3 shadow-xs">
          <div className="flex items-center gap-2">
            <ListChecks className="size-4 shrink-0 text-muted-foreground" />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-foreground">{panel.title}</p>
              <p className="truncate text-xs text-muted-foreground">
                {translate(
                  'components.native-chat.tuiMenu.waiting',
                  'Claude is waiting on this menu.'
                )}
              </p>
            </div>
            <Button
              type="button"
              size="icon-xs"
              variant="ghost"
              disabled={busy}
              aria-label={translate('components.native-chat.tuiPanel.close', 'Close')}
              onClick={control.close}
            >
              <X />
            </Button>
          </div>
          {panel.body.map((paragraph) => (
            <p key={paragraph} className="break-words text-xs text-muted-foreground">
              {paragraph}
            </p>
          ))}
          {panel.rows.length > 0 ? (
            <div className="scrollbar-sleek flex max-h-80 flex-col overflow-y-auto">
              {panel.moreAbove > 0 ? (
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => control.showMore('above')}
                >
                  {moreLabel(panel.moreAbove)}
                </Button>
              ) : null}
              {panel.rows.map((row) => (
                <NativeChatTuiPanelRow
                  key={row.key}
                  row={row}
                  mono={false}
                  disabled={busy}
                  onChoose={control.choose}
                />
              ))}
              {panel.moreBelow > 0 ? (
                <Button
                  type="button"
                  size="xs"
                  variant="ghost"
                  disabled={busy}
                  onClick={() => control.showMore('below')}
                >
                  {moreLabel(panel.moreBelow)}
                </Button>
              ) : null}
            </div>
          ) : null}
          {onSwitchToTerminal ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="self-start"
              onClick={onSwitchToTerminal}
            >
              <SquareTerminal />
              {translate('components.native-chat.tuiMenu.openTerminal', 'Open in terminal')}
            </Button>
          ) : null}
        </div>
      </div>
    </div>
  )
}

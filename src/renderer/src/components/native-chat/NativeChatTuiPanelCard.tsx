import { useState } from 'react'
import { ChevronLeft, History, Plug, Wrench, X } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { translate } from '@/i18n/i18n'
import { cn } from '@/lib/utils'
import type { ChatTuiPanel, ChatTuiPanelRow, ChatTuiPanelStatus } from './native-chat-tui-panel'
import type { NativeChatTuiPanelControl } from './use-native-chat-tui-panel'

const STATUS_DOT: Record<ChatTuiPanelStatus, string> = {
  connected: 'bg-status-success',
  disabled: 'bg-status-idle',
  failed: 'bg-destructive',
  attention: 'bg-status-warning'
}

function statusLabel(status: ChatTuiPanelStatus): string {
  switch (status) {
    case 'connected':
      return translate('components.native-chat.tuiPanel.status.connected', 'Connected')
    case 'disabled':
      return translate('components.native-chat.tuiPanel.status.disabled', 'Disabled')
    case 'failed':
      return translate('components.native-chat.tuiPanel.status.failed', 'Failed')
    case 'attention':
      return translate('components.native-chat.tuiPanel.status.attention', 'Needs attention')
  }
}

function PanelIcon({ kind }: { kind: ChatTuiPanel['kind'] }): React.JSX.Element {
  const className = 'size-4 shrink-0 text-muted-foreground'
  if (kind === 'resume') {
    return <History className={className} />
  }
  return kind === 'mcpTool' ? <Wrench className={className} /> : <Plug className={className} />
}

function PanelRow({
  row,
  mono,
  disabled,
  onChoose
}: {
  row: ChatTuiPanelRow
  mono: boolean
  disabled: boolean
  onChoose: (row: ChatTuiPanelRow) => void
}): React.JSX.Element {
  return (
    <button
      type="button"
      disabled={disabled}
      onClick={() => onChoose(row)}
      className="flex w-full items-center gap-2 rounded-md px-2 py-1.5 text-left transition-colors hover:bg-accent focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring disabled:opacity-60"
    >
      {row.status ? (
        <span
          role="img"
          aria-label={statusLabel(row.status)}
          className={cn('size-2 shrink-0 rounded-full', STATUS_DOT[row.status])}
        />
      ) : null}
      <span className="min-w-0 flex-1">
        <span className={cn('block truncate text-sm text-foreground', mono && 'font-mono text-xs')}>
          {row.label}
        </span>
        {row.detail && !row.status ? (
          <span className="block truncate text-xs text-muted-foreground">{row.detail}</span>
        ) : null}
      </span>
      {row.detail && row.status ? (
        <span className="shrink-0 text-xs text-muted-foreground">{row.detail}</span>
      ) : null}
    </button>
  )
}

/** A Claude Code overlay (/resume, /mcp and its views) as a chat card, driven through the pane (ORCA-1687, S2). */
export function NativeChatTuiPanelCard({
  control
}: {
  control: NativeChatTuiPanelControl
}): React.JSX.Element {
  const { panel, busy } = control
  const [search, setSearch] = useState(panel.search ?? '')
  const [shownSearch, setShownSearch] = useState(panel.search)
  // Follow the TUI when it changes the search itself (Esc clears it).
  if (panel.search !== shownSearch) {
    setShownSearch(panel.search)
    if (panel.search === '') {
      setSearch('')
    }
  }
  // The header has its own Back, so the server view's own "Back" row would be a second one.
  const rows =
    panel.kind === 'mcpServer' ? panel.rows.filter((row) => row.label !== 'Back') : panel.rows
  let lastHeading: string | null = null
  const moreLabel = (count: number): string =>
    translate('components.native-chat.tuiPanel.showMore', 'Show {{count}} more', { count })

  return (
    <div className="shrink-0 bg-background" data-testid="native-chat-tui-panel">
      <div className="mx-auto w-full max-w-4xl px-3 pt-2 pb-1 sm:px-4">
        <div className="flex w-full flex-col gap-2 rounded-lg border border-input bg-card px-4 py-3 shadow-xs">
          <div className="flex items-center gap-2">
            {panel.back ? (
              <Button
                type="button"
                size="icon-xs"
                variant="ghost"
                disabled={busy}
                aria-label={translate('components.native-chat.tuiPanel.back', 'Back')}
                onClick={control.back}
              >
                <ChevronLeft />
              </Button>
            ) : (
              <PanelIcon kind={panel.kind} />
            )}
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm font-semibold text-foreground">{panel.title}</p>
              {panel.subtitle ? (
                <p className="truncate text-xs text-muted-foreground">{panel.subtitle}</p>
              ) : null}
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
          {panel.search !== null ? (
            <Input
              value={search}
              autoFocus
              placeholder={translate('components.native-chat.tuiPanel.search', 'Search sessions')}
              onChange={(event) => {
                setSearch(event.target.value)
                control.setSearch(event.target.value)
              }}
            />
          ) : null}
          {panel.fields.length > 0 ? (
            <dl className="grid grid-cols-[auto_1fr] gap-x-3 gap-y-1 text-xs">
              {panel.fields.map((field) => (
                <div key={field.label} className="contents">
                  <dt className="text-muted-foreground">{field.label}</dt>
                  <dd className="min-w-0 break-all font-mono text-foreground">{field.value}</dd>
                </div>
              ))}
            </dl>
          ) : null}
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
            {rows.map((row) => {
              const heading = row.heading !== lastHeading ? row.heading : null
              lastHeading = row.heading
              return (
                <div key={row.key}>
                  {heading ? (
                    <p className="px-2 pt-2 pb-1 text-xs font-medium text-muted-foreground">
                      {heading}
                    </p>
                  ) : null}
                  <PanelRow
                    row={row}
                    mono={panel.kind === 'mcpTools'}
                    disabled={busy}
                    onChoose={control.choose}
                  />
                </div>
              )
            })}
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
            {panel.body.length > 0 ? (
              <pre className="whitespace-pre-wrap break-words font-mono text-xs text-foreground">
                {panel.body.join('\n')}
              </pre>
            ) : null}
            {panel.empty ? (
              <p className="px-2 py-1.5 text-sm text-muted-foreground">{panel.empty}</p>
            ) : null}
          </div>
        </div>
      </div>
    </div>
  )
}

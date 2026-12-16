import { ShieldAlert, SquareTerminal } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { translate } from '@/i18n/i18n'
import { codexHooksDialogText } from './native-chat-codex-hooks-copy'
import type { ChatTuiPanelRow } from '../../../../shared/native-chat-tui-panel'
import type { NativeChatTuiPanelControl } from './use-native-chat-tui-panel'

// Why: this choice opens Codex's hook table, which only the terminal can drive (ORCA-1734).
const isTerminalOnlyRow = (kind: string, row: ChatTuiPanelRow): boolean =>
  kind === 'codexHooksDialog' && row.label === 'Review hooks'

/** A Claude Code first-run dialog or Codex's hooks review as a card with its own choices (ORCA-1687, S3b). */
export function NativeChatTuiDialogCard({
  control,
  onSwitchToTerminal
}: {
  control: NativeChatTuiPanelControl
  onSwitchToTerminal?: () => void
}): React.JSX.Element {
  const { panel, busy } = control
  const text = (line: string): string =>
    panel.kind === 'codexHooksDialog' ? codexHooksDialogText(line) : line
  return (
    <div className="shrink-0 bg-background" data-testid="native-chat-tui-dialog">
      <div className="mx-auto w-full max-w-4xl px-3 pt-2 pb-1 sm:px-4">
        <div className="flex w-full flex-col gap-2 rounded-lg border border-input bg-card px-4 py-3 shadow-xs">
          <div className="flex items-start gap-2">
            <ShieldAlert className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            <p className="min-w-0 text-sm font-semibold text-foreground">{text(panel.title)}</p>
          </div>
          <div className="scrollbar-sleek flex max-h-60 flex-col gap-1.5 overflow-y-auto">
            {panel.body.map((paragraph) => (
              <p key={paragraph} className="break-words text-xs text-muted-foreground">
                {text(paragraph)}
              </p>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            {panel.rows.map((row) =>
              isTerminalOnlyRow(panel.kind, row) ? (
                onSwitchToTerminal ? (
                  <Button
                    key={row.key}
                    type="button"
                    size="sm"
                    variant="outline"
                    onClick={onSwitchToTerminal}
                  >
                    <SquareTerminal />
                    {translate(
                      'components.native-chat.tuiDialog.reviewHooksInTerminal',
                      'Review in terminal'
                    )}
                  </Button>
                ) : null
              ) : (
                <Button
                  key={row.key}
                  type="button"
                  size="sm"
                  variant="outline"
                  disabled={busy}
                  onClick={() => control.choose(row)}
                >
                  {text(row.label)}
                </Button>
              )
            )}
          </div>
        </div>
      </div>
    </div>
  )
}

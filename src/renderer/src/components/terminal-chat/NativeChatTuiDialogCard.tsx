import { ShieldAlert } from 'lucide-react'
import { Button } from '@/components/ui/button'
import type { NativeChatTuiPanelControl } from './use-native-chat-tui-panel'

/** One of Claude Code's first-run dialogs as a card with its own choices (ORCA-1687, S3b). */
export function NativeChatTuiDialogCard({
  control
}: {
  control: NativeChatTuiPanelControl
}): React.JSX.Element {
  const { panel, busy } = control
  return (
    <div className="shrink-0 bg-background" data-testid="native-chat-tui-dialog">
      <div className="mx-auto w-full max-w-4xl px-3 pt-2 pb-1 sm:px-4">
        <div className="flex w-full flex-col gap-2 rounded-lg border border-input bg-card px-4 py-3 shadow-xs">
          <div className="flex items-start gap-2">
            <ShieldAlert className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
            <p className="min-w-0 text-sm font-semibold text-foreground">{panel.title}</p>
          </div>
          <div className="scrollbar-sleek flex max-h-60 flex-col gap-1.5 overflow-y-auto">
            {panel.body.map((paragraph) => (
              <p key={paragraph} className="break-words text-xs text-muted-foreground">
                {paragraph}
              </p>
            ))}
          </div>
          <div className="flex flex-wrap gap-2">
            {panel.rows.map((row) => (
              <Button
                key={row.key}
                type="button"
                size="sm"
                variant="outline"
                disabled={busy}
                onClick={() => control.choose(row)}
              >
                {row.label}
              </Button>
            ))}
          </div>
        </div>
      </div>
    </div>
  )
}

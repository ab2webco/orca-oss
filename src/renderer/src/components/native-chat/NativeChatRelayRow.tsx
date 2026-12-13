import { useState } from 'react'
import { ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import { translate } from '@/i18n/i18n'
import type { NativeChatRelayTurn } from '../../../../shared/native-chat-relay-turns'

function relayLabel(relay: NativeChatRelayTurn): string {
  switch (relay.kind) {
    case 'dispatch-brief':
      return translate('components.native-chat.relay.dispatchBrief', 'Task from the lead')
    case 'background-task':
      if (relay.taskStatus === 'failed') {
        return translate(
          'components.native-chat.relay.backgroundTaskFailed',
          'Background task failed'
        )
      }
      if (relay.taskStatus === 'killed') {
        return translate(
          'components.native-chat.relay.backgroundTaskKilled',
          'Background task stopped'
        )
      }
      return translate('components.native-chat.relay.backgroundTask', 'Background task')
    case 'plugin':
      return relay.source
        ? translate('components.native-chat.relay.namedPlugin', '{{value0}} plugin', {
            value0: relay.source
          })
        : translate('components.native-chat.relay.plugin', 'Plugin')
    case 'system':
      return relay.source ?? translate('components.native-chat.relay.system', 'System')
  }
}

/** A turn Orca, a plugin or a background task started, folded to one line that opens in place
 *  (ORCA-1687), styled like a tool run so it reads as machinery, not as the person's message. */
export function NativeChatRelayRow({ relay }: { relay: NativeChatRelayTurn }): React.JSX.Element {
  const [open, setOpen] = useState(false)
  return (
    <div data-native-chat-relay={relay.kind}>
      <button
        type="button"
        onClick={() => setOpen((value) => !value)}
        aria-expanded={open}
        className="group flex w-full items-center gap-1.5 py-0.5 text-left"
      >
        <span
          className={cn(
            'shrink-0 font-mono text-[11px] font-bold transition-colors',
            relay.taskStatus === 'failed'
              ? 'text-destructive/80 group-hover:text-destructive'
              : 'text-muted-foreground group-hover:text-foreground/80'
          )}
        >
          {relayLabel(relay)}
        </span>
        <span className="min-w-0 truncate font-mono text-[11px] text-muted-foreground transition-colors group-hover:text-foreground/80">
          {relay.summary}
        </span>
        <ChevronRight
          className={cn(
            'size-3.5 shrink-0 text-muted-foreground transition-all',
            open ? 'rotate-90 opacity-100' : 'opacity-0 group-hover:opacity-100'
          )}
        />
      </button>
      {open ? (
        <pre className="mt-1 max-h-64 overflow-auto whitespace-pre-wrap break-words rounded bg-accent p-2 font-mono text-[11px] text-foreground/80 scrollbar-sleek">
          {relay.body}
        </pre>
      ) : null}
    </div>
  )
}

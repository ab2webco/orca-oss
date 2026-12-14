import { NativeChatTuiDialogCard } from './NativeChatTuiDialogCard'
import { isTuiDialogKind } from './native-chat-tui-dialog'
import { useNativeChatTerminalScreen } from './native-chat-terminal-screen-context'
import { useNativeChatTuiPanel } from './use-native-chat-tui-panel'

/** Codex's hooks review or a Claude Code first-run dialog as a card above the composer (ORCA-1734). */
export function NativeChatTerminalDialogSlot({
  enabled,
  sendRaw,
  onSwitchToTerminal
}: {
  enabled: boolean
  sendRaw: (raw: string) => void
  onSwitchToTerminal?: () => void
}): React.JSX.Element | null {
  const readTerminalScreen = useNativeChatTerminalScreen()
  const control = useNativeChatTuiPanel({
    enabled: enabled && readTerminalScreen !== undefined,
    readTerminalScreen,
    sendRaw
  })
  if (!control || !isTuiDialogKind(control.panel.kind)) {
    return null
  }
  return <NativeChatTuiDialogCard control={control} onSwitchToTerminal={onSwitchToTerminal} />
}

import { NativeChatTuiDialogCard } from './NativeChatTuiDialogCard'
import { NativeChatTuiPanelCard } from './NativeChatTuiPanelCard'
import { isTuiDialogKind } from './native-chat-tui-dialog'
import { useNativeChatTerminalScreen } from './native-chat-terminal-screen-context'
import { useNativeChatTuiPanel } from './use-native-chat-tui-panel'

/** Codex's hooks review, a Claude Code first-run dialog, or its /resume and /mcp overlays as a card above the composer (ORCA-1734). */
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
  if (!control) {
    return null
  }
  if (!isTuiDialogKind(control.panel.kind)) {
    return <NativeChatTuiPanelCard control={control} />
  }
  return <NativeChatTuiDialogCard control={control} onSwitchToTerminal={onSwitchToTerminal} />
}

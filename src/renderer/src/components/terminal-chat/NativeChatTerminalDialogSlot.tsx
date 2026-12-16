import { NativeChatTuiScreenCard } from './NativeChatTuiScreenCard'
import { useNativeChatTerminalScreen } from './native-chat-terminal-screen-context'
import { useNativeChatTuiPanel } from './use-native-chat-tui-panel'

/** Codex's hooks review, a Claude Code first-run screen, sign-in, or any of its menus as a card above the composer (ORCA-1734, ORCA-1708). */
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
  return <NativeChatTuiScreenCard control={control} onSwitchToTerminal={onSwitchToTerminal} />
}

import { NativeChatTuiDialogCard } from './NativeChatTuiDialogCard'
import { NativeChatTuiLoginCard, NativeChatTuiSignedOutCard } from './NativeChatTuiLoginCard'
import { NativeChatTuiMenuCard } from './NativeChatTuiMenuCard'
import { NativeChatTuiPanelCard } from './NativeChatTuiPanelCard'
import { isTuiDialogKind } from '../../../../shared/native-chat-tui-dialog'
import type { NativeChatTuiPanelControl } from './use-native-chat-tui-panel'

/** The card for whatever Claude Code or Codex shows on the pane's screen and waits on. */
export function NativeChatTuiScreenCard({
  control,
  onSwitchToTerminal
}: {
  control: NativeChatTuiPanelControl
  onSwitchToTerminal?: () => void
}): React.JSX.Element {
  const { kind } = control.panel
  if (kind === 'signedOut') {
    return <NativeChatTuiSignedOutCard control={control} />
  }
  if (kind === 'login') {
    return <NativeChatTuiLoginCard control={control} />
  }
  if (kind === 'tuiMenu') {
    return <NativeChatTuiMenuCard control={control} onSwitchToTerminal={onSwitchToTerminal} />
  }
  return isTuiDialogKind(kind) ? (
    <NativeChatTuiDialogCard control={control} onSwitchToTerminal={onSwitchToTerminal} />
  ) : (
    <NativeChatTuiPanelCard control={control} />
  )
}

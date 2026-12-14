// ORCA-1718 stand-in: our build has no bots, so a chat never opens on a new bot's first screen.
import type { NativeChatFirstScreen } from '../../../../shared/bots/bot-first-screen'

export function BotFirstScreen(_props: {
  firstScreen: NativeChatFirstScreen
  isVisible: boolean
}): React.JSX.Element | null {
  return null
}

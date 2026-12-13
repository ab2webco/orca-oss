// ORCA-1718 stand-in: our build has no bots, so no chat greets as one.
import type { NativeChatPersona } from '../native-chat/host-access/NativeChatEmptyState'
import type { BotChatHome } from './bot-workspace'

export function useBotChatPersona(_home: BotChatHome | null): NativeChatPersona | null {
  return null
}

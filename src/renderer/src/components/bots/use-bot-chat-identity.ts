// ORCA-1718 stand-in: our build has no bots, so no chat belongs to one.
import type { Bot } from '../../../../shared/bot-types'
import { useNativeChatTabOwnerWorktreeId } from '../native-chat/pane/ownership/use-native-chat-tab-owner'
import type { NativeChatStructuredViewProps } from '../native-chat/native-chat-view-types'
import type { BotOutfitArt } from './BotAvatar'

export type BotChatIdentity = {
  showName?: boolean
  name: string
  src: string | null
  /** The outfit's art, drawn over `src`. */
  outfit?: BotOutfitArt | null
  fallback: string
}

export function useBotChatOwner(
  props: Pick<NativeChatStructuredViewProps, 'tabId' | 'sessionId' | 'target'>
): { ownerWorktreeId: string | null; turnBot: BotChatIdentity | null; bot: Bot | null } {
  return { ownerWorktreeId: useNativeChatTabOwnerWorktreeId(props.tabId), turnBot: null, bot: null }
}

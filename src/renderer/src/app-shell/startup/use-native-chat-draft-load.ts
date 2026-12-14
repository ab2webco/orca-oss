import { useEffect } from 'react'
import { startNativeChatDraftLoad } from '@/components/native-chat/drafts/native-chat-draft-startup'

/** Loads the saved chat drafts as the window starts, as upstream's App does: a chat keeps its model
 *  and Fast picks on its draft, which refuses them until the drafts have loaded. */
export function useNativeChatDraftLoad(): void {
  useEffect(startNativeChatDraftLoad, [])
}

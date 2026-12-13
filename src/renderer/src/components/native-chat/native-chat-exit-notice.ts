import { toast } from 'sonner'
import { translate } from '@/i18n/i18n'

/** Why Orca, not the user, switched a chat tab back to its terminal. */
export type NativeChatExitReason = 'agent-exited' | 'no-chat-agent'

const noticedTabIds = new Set<string>()

/** Says once per tab why its chat became a terminal, so Orca's switch never reads as a flicker (ORCA-1687). */
export function noticeNativeChatExit(tabId: string, reason: NativeChatExitReason): void {
  if (noticedTabIds.has(tabId)) {
    return
  }
  noticedTabIds.add(tabId)
  toast.info(
    reason === 'agent-exited'
      ? translate(
          'components.native-chat.exitNotice.agentExited',
          'The agent exited, so this tab shows its terminal.'
        )
      : translate(
          'components.native-chat.exitNotice.noChatAgent',
          'This pane runs no agent the chat can show, so the tab shows its terminal.'
        )
  )
}

export function resetNativeChatExitNoticesForTests(): void {
  noticedTabIds.clear()
}

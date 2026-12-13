import type { TuiAgent } from '../../../shared/tui-agent'

export type NativeChatLaunchPrompt = {
  tabId: string
  agent: TuiAgent
  text: string
  createdAt: number
  failed?: boolean
}

export type { NativeChatLaunchDraft } from '../components/native-chat/drafts/native-chat-launch-prompt'

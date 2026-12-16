import { describe, expect, it } from 'vitest'
import { resolveAgentLaunchRoute } from './agent-launch-routing'
import { resolveAgentMenuSelection } from './agent-menu-selection'
import { newAgentLaunchesMayOpenChats } from '@/runtime/native-chat/local-sessions/local-structured-chats'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../../../shared/execution-host/execution-host'
import { STRUCTURED_AGENT_SESSION_RUNTIME_CAPABILITY } from '../../../../../../shared/agent-session/capabilities/agent-session-runtime-capabilities'

// The owner's call (ORCA-1775): with Experimental > Chat UI off every agent opens as a terminal,
// whatever Open agents as or the agent's own row says, and turning it back on restores those choices.
const savedChat = { agentDefaultSurface: 'chat' as const, nativeChatProviders: { claude: true } }
const chatUiOff = { ...savedChat, experimentalNativeChat: false }
const chatUiOn = { ...savedChat, experimentalNativeChat: true }

const localClaude = {
  agent: 'claude' as const,
  executionHostId: LOCAL_EXECUTION_HOST_ID,
  hostCapabilities: [STRUCTURED_AGENT_SESSION_RUNTIME_CAPABILITY]
}

describe('Chat UI off routes every default launch to a terminal', () => {
  it('the + menu route opens a terminal, and a chat again once Chat UI is on', () => {
    expect(resolveAgentLaunchRoute({ ...localClaude, settings: chatUiOff })).toBe('terminal-tui')
    expect(resolveAgentLaunchRoute({ ...localClaude, settings: savedChat })).toBe('terminal-tui')
    expect(resolveAgentLaunchRoute({ ...localClaude, settings: chatUiOn })).toBe(
      'structured-native-chat'
    )
  })

  it("the + menu's default row picks the terminal", () => {
    const pick = (settings: typeof chatUiOn) =>
      resolveAgentMenuSelection({
        agent: 'claude',
        settings,
        executionHostId: LOCAL_EXECUTION_HOST_ID,
        inventoryReady: true,
        answer: 'yes',
        chatPending: false,
        plain: false
      }).choice?.route
    expect(pick(chatUiOff)).toBe('terminal-tui')
    expect(pick(chatUiOn)).toBe('structured-native-chat')
  })

  it('an empty workspace does not seed its default agent as a chat', () => {
    expect(newAgentLaunchesMayOpenChats(chatUiOff)).toBe(false)
    expect(newAgentLaunchesMayOpenChats(savedChat)).toBe(false)
    expect(newAgentLaunchesMayOpenChats(chatUiOn)).toBe(true)
  })
})

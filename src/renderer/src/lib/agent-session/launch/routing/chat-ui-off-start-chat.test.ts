import { describe, expect, it } from 'vitest'
import { resolveAgentLaunchRoute, structuredAgentLaunchDowngrade } from './agent-launch-routing'
import { resolveAgentMenuSelection } from './agent-menu-selection'
import { LOCAL_EXECUTION_HOST_ID } from '../../../../../../shared/execution-host/execution-host'
import { STRUCTURED_AGENT_SESSION_RUNTIME_CAPABILITY } from '../../../../../../shared/agent-session/capabilities/agent-session-runtime-capabilities'

// The owner's call (ORCA-1775): with Experimental > Chat UI off nothing opens a chat,
// an explicit "Start chat" included.
type Settings = { agentDefaultSurface: 'terminal'; experimentalNativeChat?: boolean }
const chatUiOff: Settings = {
  agentDefaultSurface: 'terminal' as const,
  experimentalNativeChat: false
}
const chatUiAbsent: Settings = { agentDefaultSurface: 'terminal' as const }
const chatUiOn: Settings = {
  agentDefaultSurface: 'terminal' as const,
  experimentalNativeChat: true
}

const localClaude = {
  agent: 'claude' as const,
  executionHostId: LOCAL_EXECUTION_HOST_ID,
  hostCapabilities: [STRUCTURED_AGENT_SESSION_RUNTIME_CAPABILITY]
}

describe('Chat UI off turns an explicit Start chat into a terminal', () => {
  it('the route ignores preferredSurface chat, and opens the chat once Chat UI is on', () => {
    const route = (settings: Settings) =>
      resolveAgentLaunchRoute({ ...localClaude, preferredSurface: 'chat', settings })
    expect(route(chatUiOff)).toBe('terminal-tui')
    expect(route(chatUiAbsent)).toBe('terminal-tui')
    expect(route(chatUiOn)).toBe('structured-native-chat')
  })

  it('a chat the route refused is not reported as a downgrade', () => {
    expect(
      structuredAgentLaunchDowngrade(
        { ...localClaude, hostCapabilities: [], preferredSurface: 'chat', settings: chatUiOff },
        'terminal-tui'
      )
    ).toBeNull()
  })

  it('the menu row asking for surface chat or preferredSurface chat picks the terminal', () => {
    const pick = (settings: Settings, ask: { surface?: 'chat'; preferredSurface?: 'chat' }) =>
      resolveAgentMenuSelection({
        agent: 'claude',
        ...ask,
        settings,
        executionHostId: LOCAL_EXECUTION_HOST_ID,
        inventoryReady: true,
        answer: 'yes',
        chatPending: false,
        plain: false
      }).choice
    for (const ask of [{ surface: 'chat' as const }, { preferredSurface: 'chat' as const }]) {
      expect(pick(chatUiOff, ask)?.route).toBe('terminal-tui')
      expect(pick(chatUiAbsent, ask)?.route).toBe('terminal-tui')
      expect(pick(chatUiOn, ask)?.route).toBe('structured-native-chat')
    }
    expect(pick(chatUiOff, { surface: 'chat' })?.requestedSurface).toBe('terminal')
  })
})

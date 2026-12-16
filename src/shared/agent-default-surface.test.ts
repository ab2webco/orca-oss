import { describe, expect, it } from 'vitest'
import {
  agentDefaultSurfaceUpdates,
  agentOpensAsChat,
  migratedAgentDefaultSurface,
  resolveAgentDefaultSurface,
  savedAgentDefaultSurface
} from './agent-default-surface'

describe('resolveAgentDefaultSurface', () => {
  it('keeps a profile that opened agents in chat from Experimental on Chat', () => {
    expect(
      resolveAgentDefaultSurface({
        experimentalNativeChat: true,
        openAgentTabsInChatByDefault: true
      })
    ).toBe('chat')
  })

  it('keeps the saved Chat from the old default view while the chat view is off', () => {
    expect(
      savedAgentDefaultSurface({
        experimentalNativeChat: false,
        openAgentTabsInChatByDefault: true
      })
    ).toBe('chat')
  })

  it('reads Terminal with Experimental > Chat UI off, and the saved Chat again once it is on', () => {
    const saved = { agentDefaultSurface: 'chat' as const, nativeChatProviders: { claude: true } }
    expect(resolveAgentDefaultSurface({ ...saved, experimentalNativeChat: false })).toBe('terminal')
    expect(resolveAgentDefaultSurface(saved)).toBe('terminal')
    expect(resolveAgentDefaultSurface({ ...saved, experimentalNativeChat: true })).toBe('chat')
  })

  it('reads Terminal for a new profile', () => {
    expect(resolveAgentDefaultSurface({})).toBe('terminal')
    expect(resolveAgentDefaultSurface(null)).toBe('terminal')
  })

  it('lets a saved choice win over the old pair', () => {
    expect(
      resolveAgentDefaultSurface({
        agentDefaultSurface: 'terminal',
        experimentalNativeChat: true,
        openAgentTabsInChatByDefault: true
      })
    ).toBe('terminal')
  })
})

describe('agentOpensAsChat', () => {
  it("uses an agent's own choice before the default", () => {
    const settings = {
      experimentalNativeChat: true,
      agentDefaultSurface: 'chat' as const,
      nativeChatProviders: { codex: false }
    }
    expect(agentOpensAsChat(settings, 'codex')).toBe(false)
    expect(agentOpensAsChat(settings, 'claude')).toBe(true)
  })

  it('follows the default for an agent with no choice of its own', () => {
    expect(
      agentOpensAsChat({ experimentalNativeChat: true, agentDefaultSurface: 'terminal' }, 'gemini')
    ).toBe(false)
    expect(
      agentOpensAsChat(
        { experimentalNativeChat: true, nativeChatProviders: { gemini: true } },
        'gemini'
      )
    ).toBe(true)
  })

  it('never opens a chat with Experimental > Chat UI off, whatever Open agents as or the agent says', () => {
    const chat = { agentDefaultSurface: 'chat' as const, nativeChatProviders: { claude: true } }
    expect(agentOpensAsChat({ ...chat, experimentalNativeChat: false }, 'claude')).toBe(false)
    expect(agentOpensAsChat(chat, 'codex')).toBe(false)
  })
})

describe('agentDefaultSurfaceUpdates', () => {
  it('mirrors Chat into the old pair so an older client opens chats too', () => {
    expect(agentDefaultSurfaceUpdates('chat')).toEqual({
      agentDefaultSurface: 'chat',
      agentDefaultSurfaceChosen: true,
      openAgentTabsInChatByDefault: true,
      experimentalNativeChat: true
    })
  })

  it('leaves the chat view switch alone for Terminal', () => {
    expect(agentDefaultSurfaceUpdates('terminal')).toEqual({
      agentDefaultSurface: 'terminal',
      agentDefaultSurfaceChosen: true,
      openAgentTabsInChatByDefault: false
    })
  })
})

describe('migratedAgentDefaultSurface', () => {
  it("carries an existing user's Experimental chat choice into Open agents as", () => {
    expect(
      migratedAgentDefaultSurface({
        experimentalNativeChat: true,
        openAgentTabsInChatByDefault: true
      })
    ).toEqual({ agentDefaultSurface: 'chat' })
  })
})

import { describe, expect, it } from 'vitest'
import {
  agentDefaultSurfaceUpdates,
  agentOpensAsChat,
  migratedAgentDefaultSurface,
  resolveAgentDefaultSurface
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

  it('keeps Chat when the old default view was on with the chat view off, as Claude chats did', () => {
    expect(
      resolveAgentDefaultSurface({
        experimentalNativeChat: false,
        openAgentTabsInChatByDefault: true
      })
    ).toBe('chat')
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
    const settings = { agentDefaultSurface: 'chat' as const, nativeChatProviders: { codex: false } }
    expect(agentOpensAsChat(settings, 'codex')).toBe(false)
    expect(agentOpensAsChat(settings, 'claude')).toBe(true)
  })

  it('follows the default for an agent with no choice of its own', () => {
    expect(agentOpensAsChat({ agentDefaultSurface: 'terminal' }, 'gemini')).toBe(false)
    expect(agentOpensAsChat({ nativeChatProviders: { gemini: true } }, 'gemini')).toBe(true)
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

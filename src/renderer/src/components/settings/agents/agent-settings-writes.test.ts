import { describe, expect, it } from 'vitest'
import {
  applyAgentPermissionMode,
  YOLO_TUI_AGENT_ARGS,
  YOLO_TUI_AGENT_ENV
} from '../../../../../shared/tui-agent-permissions'
import { agentDefaultSurfaceUpdates } from '../../../../../shared/agent-default-surface'
import { summarizeAgentPermissions } from './agent-permissions-summary'
import {
  agentOffersChatChoice,
  agentOpensAsUpdates,
  agentOpensAsValue,
  agentsKeepingOwnSurface,
  followDefaultSurfaceUpdates
} from './agent-opens-as'

describe('New agents permissions (replaces the Yolo | Manual toggle)', () => {
  it('reads Full access when every agent launches with its skip flag', () => {
    expect(
      summarizeAgentPermissions({
        agentDefaultArgs: YOLO_TUI_AGENT_ARGS,
        agentDefaultEnv: YOLO_TUI_AGENT_ENV
      }).mode
    ).toBe('yolo')
  })

  it("reads each agent's own settings when no flag is set", () => {
    expect(summarizeAgentPermissions({ agentDefaultArgs: {}, agentDefaultEnv: {} }).mode).toBe(
      'manual'
    )
  })

  it('names the mode most agents use when they differ', () => {
    const summary = summarizeAgentPermissions({
      agentDefaultArgs: { ...YOLO_TUI_AGENT_ARGS, gemini: '' },
      agentDefaultEnv: YOLO_TUI_AGENT_ENV
    })
    expect(summary.mode).toBe('mixed')
    expect(summary.majorityMode).toBe('yolo')
  })

  it('Approve for me changes only the agents that have it and keeps the rest', () => {
    const updates = applyAgentPermissionMode({
      mode: 'auto',
      agentDefaultArgs: YOLO_TUI_AGENT_ARGS,
      agentDefaultEnv: YOLO_TUI_AGENT_ENV
    })
    const summary = summarizeAgentPermissions(updates)
    expect(summary.mode).toBe('auto')
    expect(summary.nonAutoMode).toBe('yolo')
  })
})

describe('Open agents as (replaces Experimental Default view)', () => {
  it('Chat writes the new key and the old pair an older client reads', () => {
    expect(agentDefaultSurfaceUpdates('chat')).toMatchObject({
      agentDefaultSurface: 'chat',
      openAgentTabsInChatByDefault: true
    })
    expect(agentDefaultSurfaceUpdates('terminal')).toMatchObject({
      agentDefaultSurface: 'terminal',
      openAgentTabsInChatByDefault: false
    })
  })
})

describe('Chat | CLI on an Installed row', () => {
  it('is offered only to agents that can open as a chat', () => {
    expect(agentOffersChatChoice('claude')).toBe(true)
    expect(agentOffersChatChoice('codex')).toBe(true)
    expect(agentOffersChatChoice('gemini')).toBe(false)
  })

  it('keeps an agent apart from the default, and drops the choice once it matches', () => {
    const settings = { agentDefaultSurface: 'chat' as const, nativeChatProviders: {} }
    expect(agentOpensAsUpdates(settings, 'codex', 'cli')).toEqual({
      nativeChatProviders: { codex: false }
    })
    expect(
      agentOpensAsUpdates({ ...settings, nativeChatProviders: { codex: false } }, 'codex', 'chat')
    ).toEqual({ nativeChatProviders: {}, experimentalNativeChat: true })
  })

  it('with Chat UI off, a row set to CLI is kept against the saved Chat default', () => {
    const settings = {
      agentDefaultSurface: 'chat' as const,
      experimentalNativeChat: false,
      nativeChatProviders: {}
    }
    expect(agentOpensAsValue(settings, 'codex')).toBe('cli')
    expect(agentOpensAsUpdates(settings, 'codex', 'cli')).toEqual({
      nativeChatProviders: { codex: false }
    })
  })

  it('names the agents kept on the other surface, and Set all clears them', () => {
    const settings = { nativeChatProviders: { codex: false }, disabledTuiAgents: [] }
    expect(agentsKeepingOwnSurface(settings, 'chat')).toEqual(['codex'])
    expect(agentsKeepingOwnSurface(settings, 'terminal')).toEqual([])
    expect(followDefaultSurfaceUpdates(settings, ['codex'])).toEqual({ nativeChatProviders: {} })
  })
})

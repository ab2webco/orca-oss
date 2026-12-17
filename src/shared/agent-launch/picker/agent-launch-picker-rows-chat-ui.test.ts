import { describe, expect, it } from 'vitest'
import { buildNewTabAgentMenuRows } from './agent-launch-picker-rows'

const settingsWith = (
  agentDefaultSurface: 'chat' | 'terminal',
  experimentalNativeChat?: boolean
) => ({ agentDefaultSurface, experimentalNativeChat })

// ORCA-1775: with Experimental > Chat UI off no row offers a chat, so no "Start chat" opens a terminal.
const rows = (experimentalNativeChat?: boolean) =>
  buildNewTabAgentMenuRows({
    settings: settingsWith('terminal', experimentalNativeChat),
    detectedOnHost: ['claude'],
    chatAgents: ['claude'],
    hostChatAnswer: () => 'yes',
    chatProgram: () => 'available'
  })

describe('the new-tab menu rows with Chat UI off', () => {
  it('offers the Claude CLI row with its Start chat, only once Chat UI is on', () => {
    expect(rows(true)).toEqual([{ kind: 'cli', agent: 'claude', chat: true }])
    expect(rows(false)).toEqual([{ kind: 'cli', agent: 'claude' }])
    expect(rows(undefined)).toEqual([{ kind: 'cli', agent: 'claude' }])
  })

  it('lists no chat row, setup chat included, on a host with no agent', () => {
    const empty = (experimentalNativeChat: boolean) =>
      buildNewTabAgentMenuRows({
        settings: settingsWith('chat', experimentalNativeChat),
        detectedOnHost: [],
        chatAgents: ['claude'],
        hostChatAnswer: () => 'yes',
        chatProgram: () => 'installable',
        offerAgentSetup: true,
        hostPlatform: 'darwin'
      }).map((row) => row.kind)
    expect(empty(false)).toEqual([])
    expect(empty(true)).toContain('chat')
  })
})

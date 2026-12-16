import { describe, expect, it } from 'vitest'
import {
  STRUCTURED_AGENT_SESSION_CLIENT_LAUNCH_MODE_CAPABILITY,
  STRUCTURED_AGENT_SESSION_RUNTIME_CAPABILITY
} from './agent-session/capabilities/agent-session-runtime-capabilities'
import {
  nativeChatPreferenceFor,
  resolveStructuredNativeChatSupport
} from './agent-launch/choices/structured-native-chat-launch-route'
import { getDefaultSettings } from './constants'
import { withTerminalOnlyAgents } from './native-chat-terminal-only-agents'
import { AGENT_SESSION_CREATE_MESSAGE_RUNTIME_CAPABILITY } from './agent-session/lifecycle/operations/agent-session-create-capabilities'
import {
  AGENT_SESSION_RENAME_EXPECTED_NAME_RUNTIME_CAPABILITY,
  STRUCTURED_AGENT_SESSION_RENAME_RUNTIME_CAPABILITY
} from './agent-session/capabilities/structured-agent-session-surface-capabilities'
import {
  RUNTIME_CAPABILITIES,
  STRUCTURED_CHAT_CREATE_MESSAGE_RUNTIME_CAPABILITY,
  STRUCTURED_CHAT_RENAME_EXPECTED_NAME_RUNTIME_CAPABILITY,
  STRUCTURED_CHAT_RENAME_RUNTIME_CAPABILITY,
  STRUCTURED_CHAT_RUNTIME_CAPABILITY
} from './protocol-version'

const ours = [...RUNTIME_CAPABILITIES]

describe('structured chat on our host', () => {
  it("advertises upstream's structured capability and not client launch mode", () => {
    expect(STRUCTURED_CHAT_RUNTIME_CAPABILITY).toBe(STRUCTURED_AGENT_SESSION_RUNTIME_CAPABILITY)
    expect(ours).toContain(STRUCTURED_AGENT_SESSION_RUNTIME_CAPABILITY)
    expect(ours).not.toContain(STRUCTURED_AGENT_SESSION_CLIENT_LAUNCH_MODE_CAPABILITY)
  })

  it('tells upstream it may send the first message inside create', () => {
    expect(STRUCTURED_CHAT_CREATE_MESSAGE_RUNTIME_CAPABILITY).toBe(
      AGENT_SESSION_CREATE_MESSAGE_RUNTIME_CAPABILITY
    )
    expect(ours).toContain(AGENT_SESSION_CREATE_MESSAGE_RUNTIME_CAPABILITY)
  })

  it("tells upstream's window it may save a chat's name here, compare-and-set included", () => {
    expect(STRUCTURED_CHAT_RENAME_RUNTIME_CAPABILITY).toBe(
      STRUCTURED_AGENT_SESSION_RENAME_RUNTIME_CAPABILITY
    )
    expect(STRUCTURED_CHAT_RENAME_EXPECTED_NAME_RUNTIME_CAPABILITY).toBe(
      AGENT_SESSION_RENAME_EXPECTED_NAME_RUNTIME_CAPABILITY
    )
    expect(ours).toContain(STRUCTURED_AGENT_SESSION_RENAME_RUNTIME_CAPABILITY)
    expect(ours).toContain(AGENT_SESSION_RENAME_EXPECTED_NAME_RUNTIME_CAPABILITY)
  })

  it("routes a Claude launch on this desktop to the chat, and keeps a paired host's on its terminal", () => {
    const launch = { agent: 'claude' as const, hostCapabilities: ours }
    expect(resolveStructuredNativeChatSupport({ ...launch, executionHostId: 'local' })).toEqual({
      supported: true
    })
    expect(
      resolveStructuredNativeChatSupport({ ...launch, executionHostId: 'runtime:paired-1' })
    ).toEqual({ supported: false, blocker: 'runtime-capability' })
  })

  it('opens Codex as a chat like Claude when chat is the default surface', () => {
    const defaults = getDefaultSettings('/home/me')
    const chatByDefault = {
      ...defaults,
      agentDefaultSurface: 'chat' as const,
      experimentalNativeChat: true
    }
    expect(nativeChatPreferenceFor(chatByDefault, 'codex')).toBe(true)
    expect(nativeChatPreferenceFor(chatByDefault, 'claude')).toBe(true)
    expect(withTerminalOnlyAgents({ codex: true, claude: true, gemini: 'yes' })).toEqual({
      codex: true,
      claude: true
    })
  })
})

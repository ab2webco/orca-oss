import type { GlobalSettings } from '../../../../../shared/global-settings-types'
import type { AgentDefaultSurface } from '../../../../../shared/native-chat/settings/native-chat-appearance-settings'
import { NATIVE_CHAT_SUPPORTED_AGENTS } from '../../../../../shared/native-chat-agent-support'
import { normalizeNativeChatProviderChoices } from '../../../../../shared/native-chat/settings/native-chat-providers'
import {
  agentOpensAsChat,
  resolveAgentDefaultSurface
} from '../../../../../shared/agent-default-surface'
import { isTuiAgentEnabled } from '../../../../../shared/tui-agent-selection'
import type { TuiAgent } from '../../../../../shared/tui-agent'

// Claude and Codex open as the structured chat; the others open their terminal in the chat view.
const CHAT_CAPABLE_AGENTS: ReadonlySet<string> = new Set([
  'claude',
  'codex',
  ...NATIVE_CHAT_SUPPORTED_AGENTS
])

/** Whether this agent's Installed row offers Chat | CLI: only agents that can really open as a chat. */
export function agentOffersChatChoice(agent: string): boolean {
  return CHAT_CAPABLE_AGENTS.has(agent)
}

export function agentOpensAsValue(
  settings: Pick<
    GlobalSettings,
    'agentDefaultSurface' | 'nativeChatProviders' | 'openAgentTabsInChatByDefault'
  > &
    Partial<Pick<GlobalSettings, 'experimentalNativeChat'>>,
  agent: TuiAgent
): 'chat' | 'cli' {
  return agentOpensAsChat(settings, agent) ? 'chat' : 'cli'
}

/**
 * One agent's Chat | CLI. A choice equal to the default is dropped so the agent keeps following
 * it, and Chat turns the chat view on, since terminal agents open in it.
 */
export function agentOpensAsUpdates(
  settings: Pick<GlobalSettings, 'agentDefaultSurface' | 'nativeChatProviders'> &
    Partial<Pick<GlobalSettings, 'openAgentTabsInChatByDefault'>>,
  agent: TuiAgent,
  value: 'chat' | 'cli'
): Pick<GlobalSettings, 'nativeChatProviders'> &
  Partial<Pick<GlobalSettings, 'experimentalNativeChat'>> {
  const choices = normalizeNativeChatProviderChoices(settings.nativeChatProviders)
  const chat = value === 'chat'
  if (chat === (resolveAgentDefaultSurface(settings) === 'chat')) {
    delete choices[agent]
  } else {
    choices[agent] = chat
  }
  return { nativeChatProviders: choices, ...(chat ? { experimentalNativeChat: true } : {}) }
}

/** Enabled agents set on their own row to the other surface, named after the default changes. */
export function agentsKeepingOwnSurface(
  settings: Pick<GlobalSettings, 'nativeChatProviders' | 'disabledTuiAgents'>,
  surface: AgentDefaultSurface
): TuiAgent[] {
  const choices = normalizeNativeChatProviderChoices(settings.nativeChatProviders)
  return Object.entries(choices)
    .filter(
      ([agent, chat]) =>
        agentOffersChatChoice(agent) &&
        isTuiAgentEnabled(agent as TuiAgent, settings.disabledTuiAgents) &&
        chat !== (surface === 'chat')
    )
    .map(([agent]) => agent as TuiAgent)
}

/** Drops these agents' own choices so they follow the default. */
export function followDefaultSurfaceUpdates(
  settings: Pick<GlobalSettings, 'nativeChatProviders'>,
  agents: readonly TuiAgent[]
): Pick<GlobalSettings, 'nativeChatProviders'> {
  const choices = normalizeNativeChatProviderChoices(settings.nativeChatProviders)
  for (const agent of agents) {
    delete choices[agent]
  }
  return { nativeChatProviders: choices }
}

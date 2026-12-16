import type { GlobalSettings } from './global-settings-types'
import type { AgentDefaultSurface } from './native-chat/settings/native-chat-appearance-settings'
import { normalizeNativeChatProviderChoices } from './native-chat/settings/native-chat-providers'

export type AgentDefaultSurfaceSettings = Partial<
  Pick<
    GlobalSettings,
    | 'agentDefaultSurface'
    | 'nativeChatProviders'
    | 'experimentalNativeChat'
    | 'openAgentTabsInChatByDefault'
  >
>

/**
 * Settings > Agents' Open agents as, as saved. A profile from before the choice reads Experimental's
 * Default view. Writes compare against this, so a choice made while Chat UI is off survives turning it on.
 */
export function savedAgentDefaultSurface(
  settings: AgentDefaultSurfaceSettings | null | undefined
): AgentDefaultSurface {
  if (settings?.agentDefaultSurface === 'chat' || settings?.agentDefaultSurface === 'terminal') {
    return settings.agentDefaultSurface
  }
  return settings?.openAgentTabsInChatByDefault === true ? 'chat' : 'terminal'
}

/** The default agents open as: Terminal while Experimental > Chat UI is off (ORCA-1775), else the saved one. */
export function resolveAgentDefaultSurface(
  settings: AgentDefaultSurfaceSettings | null | undefined
): AgentDefaultSurface {
  return settings?.experimentalNativeChat === true ? savedAgentDefaultSurface(settings) : 'terminal'
}

/**
 * Whether a new tab of this agent opens as a chat: its own Chat | CLI choice, else the default.
 * With Experimental > Chat UI off, never: the owner chose that switch over Open agents as (ORCA-1775).
 */
export function agentOpensAsChat(
  settings: AgentDefaultSurfaceSettings | null | undefined,
  agent: string | null | undefined
): boolean {
  if (settings?.experimentalNativeChat !== true) {
    return false
  }
  const own = agent
    ? normalizeNativeChatProviderChoices(settings?.nativeChatProviders)[agent]
    : null
  return typeof own === 'boolean' ? own : resolveAgentDefaultSurface(settings) === 'chat'
}

/**
 * The writes for a new default. The old Experimental pair is mirrored so an older paired client
 * still reads the choice, and Chat turns the chat view on because terminal agents open in it.
 */
export function agentDefaultSurfaceUpdates(
  surface: AgentDefaultSurface
): Pick<
  GlobalSettings,
  'agentDefaultSurface' | 'agentDefaultSurfaceChosen' | 'openAgentTabsInChatByDefault'
> &
  Partial<Pick<GlobalSettings, 'experimentalNativeChat'>> {
  return {
    agentDefaultSurface: surface,
    agentDefaultSurfaceChosen: true,
    openAgentTabsInChatByDefault: surface === 'chat',
    ...(surface === 'chat' ? { experimentalNativeChat: true } : {})
  }
}

/** Load-time migration: a profile saved before Open agents as keeps the Experimental choice it made. */
export function migratedAgentDefaultSurface(
  saved: AgentDefaultSurfaceSettings | null | undefined
): Pick<GlobalSettings, 'agentDefaultSurface'> {
  return { agentDefaultSurface: resolveAgentDefaultSurface(saved) }
}

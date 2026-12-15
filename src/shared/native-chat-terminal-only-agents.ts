import {
  normalizeNativeChatProviderChoices,
  type NativeChatProviderChoices
} from './native-chat/settings/native-chat-providers'

// Why: the agents our structured adapter cannot chat with; Claude and Codex both chat (ORCA-1728).
export const TERMINAL_ONLY_STRUCTURED_AGENTS: readonly string[] = []

/** The saved per-agent chat choices, with every agent our host cannot chat with held on its terminal. */
export function withTerminalOnlyAgents(saved: unknown): NativeChatProviderChoices {
  const choices = normalizeNativeChatProviderChoices(saved)
  for (const agent of TERMINAL_ONLY_STRUCTURED_AGENTS) {
    choices[agent] = false
  }
  return choices
}

import {
  normalizeNativeChatProviderChoices,
  type NativeChatProviderChoices
} from './native-chat/settings/native-chat-providers'

// Why: our structured adapter runs Claude only; Codex keeps its terminal until the ACP step (ORCA-1718).
export const TERMINAL_ONLY_STRUCTURED_AGENTS = ['codex'] as const

/** The saved per-agent chat choices, with every agent our host cannot chat with held on its terminal. */
export function withTerminalOnlyAgents(saved: unknown): NativeChatProviderChoices {
  const choices = normalizeNativeChatProviderChoices(saved)
  for (const agent of TERMINAL_ONLY_STRUCTURED_AGENTS) {
    choices[agent] = false
  }
  return choices
}

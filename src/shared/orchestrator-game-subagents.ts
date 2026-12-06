import {
  normalizeSubagentsField,
  type AgentStatusIpcPayload,
  type AgentSubagentSnapshot
} from './agent-status-types'

/** A pane's live subagents as game.state carries them (ORCA-1012); `startedAt` is on its host's clock. */
export type GameAgentSubagent = AgentSubagentSnapshot

/** The subagents a pane's hooks report now; none for a row only restored from disk. */
export function gameSubagentsOf(
  entries: readonly AgentStatusIpcPayload[],
  paneKey: string
): GameAgentSubagent[] | null {
  const entry = entries.find((one) => one.paneKey === paneKey)
  // Why: a restored row's children are claims from a process that may be gone.
  if (!entry || entry.restoredUnconfirmed || entry.providerSessionOnly) {
    return null
  }
  return parseGameSubagents(entry.subagents)
}

/** What a host relayed, capped and cleaned as any agent status is; null when none is usable. */
export function parseGameSubagents(value: unknown): GameAgentSubagent[] | null {
  return normalizeSubagentsField(value) ?? null
}

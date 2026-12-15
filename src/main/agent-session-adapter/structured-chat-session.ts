import type { ClaudeStructuredSession } from './claude-structured-session'
import { CodexStructuredSession } from './codex-structured-session'

/** A structured chat this host runs: Claude on its SDK, Codex on its app-server. */
export type StructuredChatSession = ClaudeStructuredSession | CodexStructuredSession

/** Claude's conversation id for a Claude chat; undefined for a Codex chat or none. */
export function claudeSessionIdOf(
  session: StructuredChatSession | undefined
): string | null | undefined {
  return session && !(session instanceof CodexStructuredSession)
    ? session.claudeSessionId
    : undefined
}

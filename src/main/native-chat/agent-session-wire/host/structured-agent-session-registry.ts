// Ours at upstream's path: only the idle check the Claude auto-update reads. Our Claude chats live
// in claudeStructuredSessions; the other agents' chats come with the chat port (ORCA-1718).

import { claudeStructuredSessions } from '../../../agent-session-adapter/claude-structured-session-registry'
import { CodexStructuredSession } from '../../../agent-session-adapter/codex-structured-session'

/** True when no chat of `agent` runs its CLI on this host, so the CLI can be replaced underneath.
 *  A chat restored from disk starts no process until it is used, so it does not count. */
export function structuredAgentIdle(agent: string, _recovered: boolean): boolean {
  if (agent !== 'claude') {
    return true
  }
  return !claudeStructuredSessions
    .list()
    .some((session) => !(session instanceof CodexStructuredSession) && session.processOpen)
}

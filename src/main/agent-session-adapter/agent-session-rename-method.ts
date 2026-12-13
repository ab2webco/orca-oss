import { CodexStructuredSession } from './codex-structured-session'
import { normalizeAgentSessionConversationName } from '../../shared/agent-session/conversation-naming/agent-session-conversation-name'
import { RenameParams } from '../../shared/rpc-contract/structured-agent-session/structured-agent-session-rename-params'
import { defineMethod, type RpcAnyMethod } from '../runtime/rpc/core'
import {
  hasDefaultAgentSessionTabTitle,
  type AgentSessionTabInventory,
  type AgentSessionTabRecord
} from './agent-session-tab-inventory'
import { unknownSession } from './agent-session-rpc-results'
import type { ClaudeStructuredSessionRegistry } from './claude-structured-session-registry'

type RenameRequest = {
  name: string
  legacyAlias?: true
  expectedName?: string | null
  expectedNameSource?: 'user' | null
}

function savedName(record: AgentSessionTabRecord): string | null {
  return record.titleSource === 'user' || !hasDefaultAgentSessionTabTitle(record)
    ? record.title
    : null
}

/**
 * Upstream's rename rules on a chat tab: a tab's old local alias never replaces a name the person
 * gave, and a rename that names the user name it expected changes nothing once that name moved on.
 */
export function chatRename(
  record: AgentSessionTabRecord,
  request: RenameRequest
): { name: string | null; applied: boolean; title?: string } {
  const current = savedName(record)
  const name = normalizeAgentSessionConversationName(request.name)
  const named = record.titleSource === 'user'
  if (name === null || (request.legacyAlias && named)) {
    return { name: current, applied: false }
  }
  if (named && current === name) {
    return { name, applied: true }
  }
  const expectationMissed =
    named &&
    ((request.expectedName !== undefined && current !== request.expectedName) ||
      (request.expectedNameSource !== undefined && request.expectedNameSource !== 'user'))
  return expectationMissed
    ? { name: current, applied: false }
    : { name, applied: true, title: name }
}

export function agentSessionRenameMethod(
  registry: ClaudeStructuredSessionRegistry,
  tabs: AgentSessionTabInventory
): RpcAnyMethod {
  return defineMethod({
    name: 'agentSession.rename',
    params: RenameParams,
    handler: async (params) => {
      const record = tabs.record(params.sessionId)
      if (!record || !registry.get(params.sessionId)) {
        return unknownSession(params.sessionId)
      }
      const { title, ...result } = chatRename(record, params)
      if (title !== undefined) {
        tabs.update(params.sessionId, { title, titleSource: 'user' })
        const session = registry.get(params.sessionId)
        if (session instanceof CodexStructuredSession && title) {
          // Why caught: Codex keeps its own name; the tab already shows the person's.
          void session.renameThread(title).catch(() => {})
        }
      }
      return result
    }
  })
}

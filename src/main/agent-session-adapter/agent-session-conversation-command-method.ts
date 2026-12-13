import type { AgentSessionConversationCommandResult } from '../../shared/agent-session/conversation-context/agent-session-conversation-command'
import type { AgentSessionMutationResult } from '../../shared/agent-session/agent-session-wire'
import { ConversationCommandParams } from '../../shared/rpc-contract/structured-agent-session/structured-agent-session-params'
import { defineMethod, type RpcAnyMethod } from '../runtime/rpc/core'
import { done, refused, unknownSession, type Refused } from './agent-session-rpc-results'
import type { ClaudeStructuredSessionRegistry } from './claude-structured-session-registry'
import { StructuredChatUnavailableError } from './claude-structured-launch'
import { CodexStructuredSession } from './codex-structured-session'

/**
 * `agentSession.conversationCommand`: a Codex chat runs `/compact`, the one command its options
 * advertise. Claude reads its commands as text, so it never reports any and is refused here.
 */
export function agentSessionConversationCommandMethod(
  registry: ClaudeStructuredSessionRegistry
): RpcAnyMethod {
  return defineMethod({
    name: 'agentSession.conversationCommand',
    params: ConversationCommandParams,
    handler: async (
      params
    ): Promise<AgentSessionMutationResult<AgentSessionConversationCommandResult> | Refused> => {
      const session = registry.get(params.envelope.sessionId)
      if (!session) {
        return unknownSession(params.envelope.sessionId)
      }
      if (!(session instanceof CodexStructuredSession) || params.command !== 'compact') {
        return refused(`This chat does not run /${params.command}.`)
      }
      const clientMessageId = params.envelope.clientOperationId
      if (session.store.submission(clientMessageId)) {
        return done(session, { command: 'compact', state: 'completed' }, true)
      }
      try {
        return done(session, await session.compact(clientMessageId))
      } catch (error) {
        if (error instanceof StructuredChatUnavailableError) {
          return refused(error.message)
        }
        throw error
      }
    }
  })
}

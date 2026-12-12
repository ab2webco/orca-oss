import {
  AGENT_SESSION_HISTORY_DEFAULT_LIMIT,
  AGENT_SESSION_INITIAL_HISTORY_LIMIT,
  type AgentSessionAttachResult,
  type AgentSessionCancelResult,
  type AgentSessionCommandsResult,
  type AgentSessionHistoryResult,
  type AgentSessionMutationResult,
  type AgentSessionPromptResult,
  type AgentSessionSendResult
} from '../../shared/agent-session/agent-session-wire'
import type { AgentSessionWireRefusal } from '../../shared/agent-session/failures/agent-session-wire-refusals'
import {
  CancelParams,
  CreateParams,
  OptionsParams,
  RespondParams,
  SendParams
} from '../../shared/rpc-contract/structured-agent-session/structured-agent-session-core-params'
import {
  HistoryParams,
  UnsubscribeParams
} from '../../shared/rpc-contract/structured-agent-session/structured-agent-session-params'
import { SubscribeParams } from '../../shared/rpc-contract/structured-agent-session/structured-agent-session-subscribe-params'
import { defineMethod, defineStreamingMethod, type RpcAnyMethod } from '../runtime/rpc/core'
import { claudeSendContent } from './claude-send-content'
import { StructuredChatUnavailableError } from './claude-structured-launch'
import type { ClaudeStructuredSession } from './claude-structured-session'
import {
  claudeStructuredSessions,
  type ClaudeStructuredSessionRegistry
} from './claude-structured-session-registry'

type Refused = { ok: false; refusal: AgentSessionWireRefusal }

function refused(
  message: string,
  code: AgentSessionWireRefusal['code'] = 'structured_agent_session_unsupported'
): Refused {
  return { ok: false, refusal: { code, message } as AgentSessionWireRefusal }
}

const APPROVAL_REFUSALS = {
  'unknown-item': ['agent_session_operation_invalid', 'That approval is not open in this chat.'],
  'unknown-option': ['agent_session_operation_invalid', 'That answer is not one of the choices.'],
  stale: ['agent_session_item_revision_stale', 'The approval changed; look at it again.'],
  'already-resolved': ['agent_session_already_resolved', 'The approval was already answered.']
} as const

function done<T>(
  session: ClaudeStructuredSession,
  value: T,
  replayed = false
): AgentSessionMutationResult<T> {
  return { ok: true, replayed, fence: session.fence, cursor: session.store.cursor, value }
}

/** The agentSession.* methods upstream's chat UI calls, served by our structured Claude sessions. */
export function agentSessionRpcMethods(
  registry: ClaudeStructuredSessionRegistry = claudeStructuredSessions
): readonly RpcAnyMethod[] {
  const unknownSession = (sessionId: string): Refused =>
    refused(`No structured chat ${sessionId} is open on this host.`)

  return [
    defineMethod({
      name: 'agentSession.create',
      params: CreateParams,
      handler: async (
        params,
        { runtime }
      ): Promise<AgentSessionMutationResult<AgentSessionAttachResult> | Refused> => {
        if ('providerHandle' in params) {
          return refused(
            'Reopening an earlier Claude conversation as a structured chat is not available yet.'
          )
        }
        if (params.agent !== 'claude') {
          return refused(`Structured chats on this host run Claude only, not ${params.agent}.`)
        }
        const worktree = await runtime.showManagedWorktree(params.worktree)
        const { session, created } = registry.create(params.envelope.sessionId, worktree)
        let firstMessage
        if (created && params.firstMessage) {
          const { text, content } = await claudeSendContent(params.firstMessage.body.blocks)
          try {
            firstMessage = await session.send({
              clientMessageId: params.firstMessage.clientMessageId,
              text,
              content
            })
          } catch (error) {
            await registry.close(session.sessionId)
            if (error instanceof StructuredChatUnavailableError) {
              return refused(error.message)
            }
            throw error
          }
        }
        return done(
          session,
          {
            sessionId: session.sessionId,
            fence: session.fence,
            page: session.history({
              direction: 'tail',
              limit: AGENT_SESSION_INITIAL_HISTORY_LIMIT
            }),
            unconfirmedClientMessageIds: [],
            ...(firstMessage ? { firstMessage } : {})
          },
          !created
        )
      }
    }),
    defineMethod({
      name: 'agentSession.send',
      params: SendParams,
      handler: async (
        params
      ): Promise<AgentSessionMutationResult<AgentSessionSendResult> | Refused> => {
        const session = registry.get(params.envelope.sessionId)
        if (!session) {
          return unknownSession(params.envelope.sessionId)
        }
        const clientMessageId = params.envelope.clientOperationId
        const replayed = session.store.submission(clientMessageId) !== undefined
        const { text, content } = await claudeSendContent(params.body.blocks)
        try {
          const submission = await session.send({ clientMessageId, text, content })
          return done(session, { clientMessageId, submission }, replayed)
        } catch (error) {
          if (error instanceof StructuredChatUnavailableError) {
            return refused(error.message)
          }
          throw error
        }
      }
    }),
    defineMethod({
      name: 'agentSession.respondToApproval',
      params: RespondParams,
      handler: async (
        params,
        ctx
      ): Promise<AgentSessionMutationResult<AgentSessionPromptResult> | Refused> => {
        const session = registry.get(params.envelope.sessionId)
        if (!session) {
          return unknownSession(params.envelope.sessionId)
        }
        const outcome = session.respondToApproval(
          {
            itemId: params.itemId,
            optionId: params.optionId,
            expectedRevision: params.expectedRevision,
            ...(params.feedback !== undefined ? { feedback: params.feedback } : {})
          },
          // Why: the resolver's opaque identity; the desktop window has no device id.
          ctx.pairedDeviceId ?? ctx.clientId ?? 'desktop'
        )
        if (outcome !== 'resolved') {
          const [code, message] = APPROVAL_REFUSALS[outcome]
          return refused(message, code)
        }
        const item = session.store.item(params.itemId)!
        if (item.body.kind !== 'approval') {
          throw new Error('An approval row changed kind.')
        }
        return done(session, {
          itemId: item.itemId,
          revision: item.revision,
          resolution: item.body.resolution
        })
      }
    }),
    defineMethod({
      name: 'agentSession.cancel',
      params: CancelParams,
      handler: async (
        params
      ): Promise<AgentSessionMutationResult<AgentSessionCancelResult> | Refused> => {
        const session = registry.get(params.envelope.sessionId)
        if (!session) {
          return unknownSession(params.envelope.sessionId)
        }
        const cancelled = await session.cancel()
        return done(session, { ...(params.turnId ? { turnId: params.turnId } : {}), cancelled })
      }
    }),
    defineMethod({
      name: 'agentSession.close',
      params: OptionsParams,
      handler: async (params) => ({ closed: await registry.close(params.sessionId) })
    }),
    defineMethod({
      name: 'agentSession.history',
      params: HistoryParams,
      handler: async (params): Promise<AgentSessionHistoryResult | Refused> => {
        const session = registry.get(params.sessionId)
        if (!session) {
          return unknownSession(params.sessionId)
        }
        const limit = params.limit ?? AGENT_SESSION_HISTORY_DEFAULT_LIMIT
        return {
          ok: true,
          page: session.history({ direction: params.direction, cursor: params.cursor, limit })
        }
      }
    }),
    defineMethod({
      name: 'agentSession.commands',
      params: OptionsParams,
      handler: async (params): Promise<AgentSessionCommandsResult> => {
        const commands = registry.get(params.sessionId)?.commandCatalog()
        return commands ? { commands } : { commandsPending: true }
      }
    }),
    defineStreamingMethod({
      name: 'agentSession.subscribe',
      params: SubscribeParams,
      handler: async (params, ctx, emit) => {
        const session = registry.get(params.sessionId)
        if (!session) {
          emit({ type: 'end' })
          return
        }
        await new Promise<void>((resolve) => {
          const stop = session.subscribe((event) => {
            emit(event)
            if (event.type === 'end') {
              resolve()
            }
          }, AGENT_SESSION_INITIAL_HISTORY_LIMIT)
          ctx.signal?.addEventListener('abort', () => {
            stop()
            resolve()
          })
        })
      }
    }),
    defineMethod({
      name: 'agentSession.unsubscribe',
      params: UnsubscribeParams,
      // Why a no-op: a subscription ends when its stream's signal aborts.
      handler: async () => ({ ok: true })
    })
  ]
}

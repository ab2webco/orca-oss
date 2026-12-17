import { structuredAgentSessionHostTabId } from '../../shared/agent-session/view/structured-agent-session-host-tab-id'
import {
  AGENT_SESSION_HISTORY_DEFAULT_LIMIT,
  AGENT_SESSION_INITIAL_HISTORY_LIMIT,
  type AgentSessionAttachResult,
  type AgentSessionCancelResult,
  type AgentSessionCommandsResult,
  type AgentSessionHistoryResult,
  type AgentSessionMutationResult,
  type AgentSessionSendResult
} from '../../shared/agent-session/agent-session-wire'
import {
  CancelParams,
  OptionsParams,
  SendParams
} from '../../shared/rpc-contract/structured-agent-session/structured-agent-session-core-params'
import {
  HistoryParams,
  UnsubscribeParams
} from '../../shared/rpc-contract/structured-agent-session/structured-agent-session-params'
import { SubscribeParams } from '../../shared/rpc-contract/structured-agent-session/structured-agent-session-subscribe-params'
import { defineMethod, defineStreamingMethod, type RpcAnyMethod } from '../runtime/rpc/core'
import { AccountCreateParams } from './agent-session-create-params'
import { agentSessionCreateSupportMethod } from './agent-session-create-support-method'
import { agentSessionHoldMethods } from './agent-session-hold-methods'
import { agentSessionOptionMethods } from './agent-session-option-methods'
import { agentSessionPromptMethods } from './agent-session-prompt-methods'
import { agentSessionRenameMethod } from './agent-session-rename-method'
import {
  agentSessionTabs,
  DEFAULT_AGENT_SESSION_TAB_TITLE,
  type AgentSessionTabInventory
} from './agent-session-tab-inventory'
import { savesClaudeSessionIn, savesPicksIn } from './agent-session-saved-chats'
import { agentSessionStatusMethods } from './agent-session-status-method'
import { done, refused, unknownSession, type Refused } from './agent-session-rpc-results'
import { claudeSendContent } from './claude-send-content'
import {
  claudeChatWorktreeId,
  closeChatTabInWindows,
  endClaudeChatFromExitCommand,
  isClaudeChatExitCommand,
  type ClaudeChatExitDeps
} from './claude-chat-exit-command'
import { codexSendBlocks, createCodexChat } from './codex-chat-create'
import { agentSessionConversationCommandMethod } from './agent-session-conversation-command-method'
import { CodexStructuredSession } from './codex-structured-session'
import { StructuredChatUnavailableError } from './claude-structured-launch'
import {
  claudeStructuredSessions,
  type ClaudeStructuredSessionRegistry
} from './claude-structured-session-registry'

/** The agentSession.* methods upstream's chat UI calls, served by our structured Claude sessions. */
export function agentSessionRpcMethods(
  registry: ClaudeStructuredSessionRegistry = claudeStructuredSessions,
  tabs: AgentSessionTabInventory = agentSessionTabs,
  exit: ClaudeChatExitDeps = {
    closeSession: async (sessionId) => {
      tabs.remove(sessionId)
      await registry.close(sessionId)
    },
    closeTab: closeChatTabInWindows
  }
): readonly RpcAnyMethod[] {
  return [
    defineMethod({
      name: 'agentSession.create',
      params: AccountCreateParams,
      handler: async (
        params,
        { runtime }
      ): Promise<AgentSessionMutationResult<AgentSessionAttachResult> | Refused> => {
        if ('providerHandle' in params) {
          return refused(
            'Reopening an earlier Claude conversation as a structured chat is not available yet.'
          )
        }
        if (params.agent === 'codex') {
          return createCodexChat({
            registry,
            tabs,
            sessionId: params.envelope.sessionId,
            tabId: params.tabId,
            worktree: await runtime.showManagedWorktree(params.worktree),
            codexAccountId: params.codexAccountId,
            firstMessage: params.firstMessage
          })
        }
        if (params.agent !== 'claude') {
          return refused(`Structured chats on this host run Claude and Codex, not ${params.agent}.`)
        }
        const worktree = await runtime.showManagedWorktree(params.worktree)
        // Why the pin is the fallback: a caller that names the pane's account wins over the worktree's.
        const claudeAccountId = params.claudeAccountId ?? worktree.claudeAccountId
        const sessionId = params.envelope.sessionId
        const { session, created } = registry.create(
          sessionId,
          { ...worktree, claudeAccountId },
          {
            onClaudeSession: savesClaudeSessionIn(tabs, sessionId),
            onPicks: savesPicksIn(tabs, sessionId)
          }
        )
        if (created) {
          tabs.add({
            tabId: params.tabId ?? structuredAgentSessionHostTabId(sessionId),
            sessionId,
            worktreeId: worktree.id,
            worktreePath: worktree.path,
            repoId: worktree.repoId,
            claudeAccountId,
            agent: 'claude',
            title: DEFAULT_AGENT_SESSION_TAB_TITLE,
            createdAt: Date.now()
          })
        }
        let firstMessage
        if (created && params.firstMessage) {
          const { text, content } = await claudeSendContent(params.firstMessage.body.blocks)
          try {
            firstMessage = await session.send({
              clientMessageId: params.firstMessage.clientMessageId,
              text,
              content,
              blocks: params.firstMessage.body.blocks
            })
          } catch (error) {
            tabs.remove(session.sessionId)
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
        if (isClaudeChatExitCommand(params.body.blocks)) {
          const worktreeId = claudeChatWorktreeId(registry, tabs, params.envelope.sessionId)
          if (worktreeId) {
            await endClaudeChatFromExitCommand(params.envelope.sessionId, worktreeId, exit)
            return refused('This chat ended.')
          }
        }
        if (!session) {
          return unknownSession(params.envelope.sessionId)
        }
        const clientMessageId = params.envelope.clientOperationId
        const replayed = session.store.submission(clientMessageId) !== undefined
        try {
          const submission =
            session instanceof CodexStructuredSession
              ? await session.send({
                  clientMessageId,
                  blocks: codexSendBlocks(params.body.blocks),
                  ...(params.body.skills ? { skills: params.body.skills } : {})
                })
              : await session.send({
                  clientMessageId,
                  ...(await claudeSendContent(params.body.blocks)),
                  blocks: params.body.blocks
                })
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
      handler: async (params) => {
        const listed = tabs.remove(params.sessionId)
        return { closed: (await registry.close(params.sessionId)) || listed }
      }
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
    }),
    ...agentSessionPromptMethods(registry),
    agentSessionRenameMethod(registry, tabs),
    agentSessionConversationCommandMethod(registry),
    ...agentSessionOptionMethods(registry),
    ...agentSessionHoldMethods(registry),
    agentSessionCreateSupportMethod(),
    ...agentSessionStatusMethods()
  ]
}

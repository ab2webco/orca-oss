import { z } from 'zod'
import { defineMethod, defineStreamingMethod, type RpcAnyMethod } from '../core'
import { TerminalViewClaudeAgent } from '../../../../shared/rpc-contract/terminal/terminal-handle-params'
import { agentHookServer } from '../../../agent-hooks/server'
import { assertTerminalAgentSendable } from '../terminal-agent-send-guard'
import type { ClaudeAgentViewResult } from '../../../../shared/agent-hook-listener/providers/claude/view/claude-agent-view'

const NOT_WRITABLE = ['terminal_guard_not_writable', 'terminal_guard_no_agent']

function claudeRowFor(paneKey: string, sessionId: string): boolean {
  return agentHookServer
    .getStatusSnapshotForPane(paneKey)
    .some((row) => row.agentType === 'claude' && row.providerSession?.id === sessionId)
}

const CLAUDE_VIEWS_CLEANUP_PREFIX = 'claude-agent-views'

function claudeViewsSubscriptionId(connectionId?: string, requestId?: string): string {
  return `${CLAUDE_VIEWS_CLEANUP_PREFIX}:${connectionId ?? 'local'}:${requestId ?? 'default'}`
}

export const TERMINAL_CLAUDE_AGENT_VIEW_METHODS: RpcAnyMethod[] = [
  defineStreamingMethod({
    name: 'terminal.subscribeClaudeAgentViews',
    params: null,
    handler: (_params, { runtime, signal, connectionId, requestId }, emit) =>
      new Promise<void>((resolve) => {
        if (signal?.aborted) {
          emit({ type: 'end' })
          resolve()
          return
        }
        const dispose = agentHookServer.claudeAgentViews.subscribe(emit)
        const id = claudeViewsSubscriptionId(connectionId, requestId)
        let released = false
        const release = (): void => {
          if (!released) {
            released = true
            dispose()
            resolve()
          }
        }
        // Why: a paired host holds the stream until the socket closes; the client's release names this id.
        runtime.registerSubscriptionCleanup(id, release, connectionId)
        signal?.addEventListener('abort', release, { once: true })
      })
  }),
  defineMethod({
    name: 'terminal.unsubscribeClaudeAgentViews',
    params: z.object({ subscriptionId: z.string().min(1).optional() }),
    handler: async (params, { runtime, connectionId }) => {
      const connection = connectionId ?? 'local'
      if (params.subscriptionId) {
        runtime.cleanupSubscription(
          `${CLAUDE_VIEWS_CLEANUP_PREFIX}:${connection}:${params.subscriptionId}`
        )
      } else {
        runtime.cleanupSubscriptionsByPrefix(`${CLAUDE_VIEWS_CLEANUP_PREFIX}:${connection}:`)
      }
      return { unsubscribed: true }
    }
  }),
  defineMethod({
    name: 'terminal.viewClaudeAgent',
    params: TerminalViewClaudeAgent,
    handler: async (params, { runtime, signal }): Promise<{ view: ClaudeAgentViewResult }> => {
      const ptyId = runtime.resolveLiveLeafForHandle(params.terminal)?.ptyId
      const paneKey = runtime.getLiveTerminalPaneKey(params.terminal)
      if (!ptyId || !paneKey) {
        return { view: { status: 'unavailable' } }
      }
      if (!claudeRowFor(paneKey, params.sessionId)) {
        return { view: { status: 'unsupported' } }
      }
      const assertWritable = (isCurrent: () => boolean = () => true): void => {
        if (
          runtime.resolveLiveLeafForHandle(params.terminal)?.ptyId !== ptyId ||
          !isCurrent() ||
          !claudeRowFor(paneKey, params.sessionId)
        ) {
          throw new Error('terminal_guard_not_writable')
        }
      }
      try {
        const view = await agentHookServer.claudeAgentViews.view({
          paneKey,
          sessionId: params.sessionId,
          agentId: params.agentId,
          signal,
          trigger: async (input, isCurrent) => {
            await assertTerminalAgentSendable({
              runtime,
              handle: params.terminal,
              assertWritable: () => assertWritable(isCurrent)
            })
            const status = await runtime.getTerminalAgentStatus(params.terminal)
            if (status.status === 'permission') {
              throw new Error('terminal_guard_permission')
            }
            const result = await runtime.sendTerminal(
              params.terminal,
              { text: input },
              {
                beforeWrite: async () => {
                  await assertTerminalAgentSendable({
                    runtime,
                    handle: params.terminal,
                    assertWritable: () => assertWritable(isCurrent)
                  })
                }
              }
            )
            return result.accepted
          }
        })
        return { view }
      } catch (error) {
        const message = error instanceof Error ? error.message : ''
        if (message === 'terminal_guard_permission') {
          return { view: { status: 'permission' } }
        }
        if (NOT_WRITABLE.includes(message)) {
          return { view: { status: 'unavailable' } }
        }
        throw error
      }
    }
  })
]

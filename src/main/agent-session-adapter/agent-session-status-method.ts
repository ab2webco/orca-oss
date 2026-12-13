import { defineStreamingMethod, type RpcAnyMethod } from '../runtime/rpc/core'
import { getSharedClaudeTranscriptsRoot } from '../claude-accounts/shared-transcript-store'
import { SubscribeTurnCompletionsParams } from '../../shared/rpc-contract/structured-agent-session/structured-agent-session-params'
import { AgentSessionStatusFeed } from './agent-session-status-feed'
import { readClaudeTranscriptTitle } from './claude-transcript-history'

export const agentSessionStatus = new AgentSessionStatusFeed((claudeSessionId) =>
  readClaudeTranscriptTitle(getSharedClaudeTranscriptsRoot(), claudeSessionId)
)

function untilAborted(
  signal: AbortSignal | undefined,
  emit: (event: { type: 'end' }) => void,
  start: () => () => void
): Promise<void> {
  if (signal?.aborted) {
    emit({ type: 'end' })
    return Promise.resolve()
  }
  return new Promise<void>((resolve) => {
    const stop = start()
    signal?.addEventListener(
      'abort',
      () => {
        stop()
        resolve()
      },
      { once: true }
    )
  })
}

/** Upstream's two chat feeds, each streamed until the caller's signal aborts: every chat's status,
 *  and the turn ends and prompts that raise its alerts. */
export function agentSessionStatusMethods(
  feed: AgentSessionStatusFeed = agentSessionStatus
): RpcAnyMethod[] {
  return [
    defineStreamingMethod({
      name: 'agentSession.subscribeStatus',
      params: null,
      handler: (_params, ctx, emit) => untilAborted(ctx.signal, emit, () => feed.subscribe(emit))
    }),
    defineStreamingMethod({
      name: 'agentSession.subscribeTurnCompletions',
      params: SubscribeTurnCompletionsParams,
      handler: (params, ctx, emit) =>
        untilAborted(ctx.signal, emit, () =>
          feed.subscribeEdges(emit, params.includePrompts === true)
        )
    })
  ]
}

import { defineStreamingMethod, type RpcAnyMethod } from '../runtime/rpc/core'
import { getSharedClaudeTranscriptsRoot } from '../claude-accounts/shared-transcript-store'
import { AgentSessionStatusFeed } from './agent-session-status-feed'
import { readClaudeTranscriptTitle } from './claude-transcript-history'

export const agentSessionStatus = new AgentSessionStatusFeed((claudeSessionId) =>
  readClaudeTranscriptTitle(getSharedClaudeTranscriptsRoot(), claudeSessionId)
)

/** Streams every chat's status until the caller's signal aborts. */
export function agentSessionStatusMethod(
  feed: AgentSessionStatusFeed = agentSessionStatus
): RpcAnyMethod {
  return defineStreamingMethod({
    name: 'agentSession.subscribeStatus',
    params: null,
    handler: async (_params, ctx, emit) => {
      if (ctx.signal?.aborted) {
        emit({ type: 'end' })
        return
      }
      await new Promise<void>((resolve) => {
        const stop = feed.subscribe(emit)
        ctx.signal?.addEventListener(
          'abort',
          () => {
            stop()
            resolve()
          },
          { once: true }
        )
      })
    }
  })
}

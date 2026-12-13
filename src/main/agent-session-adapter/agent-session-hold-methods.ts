import { HoldParams } from '../../shared/rpc-contract/structured-agent-session/structured-agent-session-params'
import { defineMethod, type RpcAnyMethod } from '../runtime/rpc/core'
import { unknownSession } from './agent-session-rpc-results'
import type { ClaudeStructuredSessionRegistry } from './claude-structured-session-registry'

/**
 * Upstream v1.4.309's hold and release, which its window calls as a chat view opens and closes.
 * Both are no-ops there too: a send starts Claude and closing the chat stops it.
 */
export function agentSessionHoldMethods(
  registry: ClaudeStructuredSessionRegistry
): readonly RpcAnyMethod[] {
  return [
    defineMethod({
      name: 'agentSession.hold',
      params: HoldParams,
      handler: async (params) => {
        if (!registry.get(params.sessionId)) {
          throw new Error(unknownSession(params.sessionId).refusal.message)
        }
        return { held: true as const }
      }
    }),
    defineMethod({
      name: 'agentSession.release',
      params: HoldParams,
      handler: async () => ({ released: true as const })
    })
  ]
}

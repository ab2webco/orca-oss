import type {
  AgentSessionModelCatalogResult,
  AgentSessionMutationResult,
  AgentSessionOptionResult
} from '../../shared/agent-session/agent-session-wire'
import { refuse } from '../../shared/agent-session/failures/agent-session-wire-refusals'
import type { AgentSessionOptionsResult } from '../../shared/agent-session/options/protocol/agent-session-options-result'
import {
  ModelCatalogParams,
  OptionsParams,
  SetOptionParams
} from '../../shared/rpc-contract/structured-agent-session/structured-agent-session-params'
import { defineMethod, type RpcAnyMethod } from '../runtime/rpc/core'
import { done, unknownSession, type Refused } from './agent-session-rpc-results'
import { claudeModelCatalogProbe } from './claude-model-catalog-probe'
import { ClaudeOptionRejectedError } from './claude-session-options'
import { CodexOptionRejectedError } from './codex-session-options'
import type { ClaudeStructuredSessionRegistry } from './claude-structured-session-registry'

/** Model, effort and Fast for upstream's chat pickers, served by a structured Claude session. */
export function agentSessionOptionMethods(
  registry: ClaudeStructuredSessionRegistry
): readonly RpcAnyMethod[] {
  return [
    defineMethod({
      name: 'agentSession.options',
      params: OptionsParams,
      handler: async (params): Promise<AgentSessionOptionsResult> => {
        const session = registry.get(params.sessionId)
        if (!session) {
          throw new Error(unknownSession(params.sessionId).refusal.message)
        }
        return session.currentOptions()
      }
    }),
    defineMethod({
      name: 'agentSession.setOption',
      params: SetOptionParams,
      handler: async (
        params
      ): Promise<AgentSessionMutationResult<AgentSessionOptionResult> | Refused> => {
        const session = registry.get(params.envelope.sessionId)
        if (!session) {
          return unknownSession(params.envelope.sessionId)
        }
        try {
          const options = await session.setOption(params.key, params.value)
          return done(session, { key: params.key, value: params.value, options })
        } catch (error) {
          if (
            error instanceof ClaudeOptionRejectedError ||
            error instanceof CodexOptionRejectedError
          ) {
            return {
              ok: false,
              refusal: refuse(
                'agent_session_operation_invalid',
                { reason: 'optionRejected' },
                error.message
              )
            }
          }
          throw error
        }
      }
    }),
    defineMethod({
      name: 'agentSession.modelCatalog',
      params: ModelCatalogParams,
      // Why a probe without a session: the picker lists the account's models before the first message.
      handler: async (params): Promise<AgentSessionModelCatalogResult> => {
        if (params.agent !== 'claude' && params.agent !== 'codex') {
          return { origin: 'unknown' }
        }
        const session = params.sessionId ? registry.get(params.sessionId) : null
        if (session) {
          return session.modelCatalog()
        }
        // Why Claude only: a Codex account lists its models once its chat's app-server runs.
        return params.agent === 'claude'
          ? claudeModelCatalogProbe.read(params)
          : { origin: 'unknown' }
      }
    })
  ]
}

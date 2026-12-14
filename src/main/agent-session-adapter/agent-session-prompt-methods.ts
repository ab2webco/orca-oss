import type {
  AgentSessionMutationResult,
  AgentSessionPromptResult
} from '../../shared/agent-session/agent-session-wire'
import type { AgentJournalItemBody } from '../../shared/agent-session/journal/agent-session-journal-types'
import {
  legacyAgentSessionQuestionAnswers,
  type AgentSessionPromptResponse
} from '../../shared/agent-session/requests/prompts/agent-session-question-answer'
import { RespondToQuestionParams } from '../../shared/rpc-contract/structured-agent-session/structured-agent-session-question-params'
import { RespondParams } from '../../shared/rpc-contract/structured-agent-session/structured-agent-session-core-params'
import { defineMethod, type RpcAnyMethod, type RpcContext } from '../runtime/rpc/core'
import { done, refused, unknownSession, type Refused } from './agent-session-rpc-results'
import type { ClaudeStructuredSessionRegistry } from './claude-structured-session-registry'

const PROMPT_REFUSALS = {
  'unknown-item': ['agent_session_operation_invalid', 'That question is not open in this chat.'],
  'invalid-response': ['agent_session_operation_invalid', 'That answer does not fit the question.'],
  stale: ['agent_session_item_revision_stale', 'The question changed; look at it again.'],
  'already-resolved': ['agent_session_already_resolved', 'The question was already answered.']
} as const

const respondToPrompt = async (
  registry: ClaudeStructuredSessionRegistry,
  params: { envelope: { sessionId: string }; itemId: string; expectedRevision: number },
  kind: 'approval' | 'question',
  ctx: RpcContext,
  responseFor: (body: AgentJournalItemBody) => AgentSessionPromptResponse | null
): Promise<AgentSessionMutationResult<AgentSessionPromptResult> | Refused> => {
  const session = registry.get(params.envelope.sessionId)
  if (!session) {
    return unknownSession(params.envelope.sessionId)
  }
  const row = session.store.item(params.itemId)
  const response = row ? responseFor(row.body) : null
  const outcome = response
    ? session.respondToPrompt(
        { itemId: params.itemId, kind, expectedRevision: params.expectedRevision },
        response,
        // Why: the resolver's opaque identity; the desktop window has no device id.
        ctx.pairedDeviceId ?? ctx.clientId ?? 'desktop'
      )
    : row
      ? 'invalid-response'
      : 'unknown-item'
  if (outcome !== 'resolved') {
    const [code, message] = PROMPT_REFUSALS[outcome]
    return refused(message, code)
  }
  const item = session.store.item(params.itemId)!
  if (item.body.kind !== 'approval' && item.body.kind !== 'question') {
    throw new Error('A prompt row changed kind.')
  }
  return done(session, {
    itemId: item.itemId,
    revision: item.revision,
    resolution: item.body.resolution
  })
}

/** Answers to Claude's tool approvals and AskUserQuestion, at the row revision the person saw. */
export function agentSessionPromptMethods(
  registry: ClaudeStructuredSessionRegistry
): RpcAnyMethod[] {
  return [
    defineMethod({
      name: 'agentSession.respondToApproval',
      params: RespondParams,
      handler: async (params, ctx) =>
        respondToPrompt(registry, params, 'approval', ctx, () => ({
          kind: 'option',
          optionId: params.optionId,
          ...(params.feedback !== undefined ? { feedback: params.feedback } : {})
        }))
    }),
    defineMethod({
      name: 'agentSession.respondToQuestion',
      params: RespondToQuestionParams,
      handler: async (params, ctx) =>
        respondToPrompt(registry, params, 'question', ctx, (body) => {
          const answers =
            params.answers ??
            (body.kind === 'question' && params.optionId !== undefined
              ? legacyAgentSessionQuestionAnswers(body, params.optionId)
              : null)
          return answers ? { kind: 'answers', answers } : null
        })
    })
  ]
}

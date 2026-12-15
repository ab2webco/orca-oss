import type { AgentSessionPromptResponse } from '../../shared/agent-session/requests/prompts/agent-session-question-answer'
import type { AgentSessionJournalBatch } from '../../shared/agent-session/agent-session-wire'
import type { CodexAppServerConnection } from '../codex/app-server/codex-app-server-connection-types'
import {
  answerCodexPrompt,
  prepareCodexPromptAnswer
} from '../codex/structured/prompts/codex-structured-prompt-replies'
import type { AgentSessionJournalStore } from './agent-session-journal-store'
import type { CodexSessionRouting } from './codex-session-routing'

export type CodexPromptOutcome =
  | 'resolved'
  | 'unknown-item'
  | 'invalid-response'
  | 'stale'
  | 'already-resolved'

/**
 * Upstream's answer order (codex-structured-prompt-ownership.ts): claim the ask, check the answer
 * before anything is written, save the resolved row, then reply to Codex. A question group replies
 * once every question in it has an answer.
 */
export function answerCodexSessionPrompt(input: {
  store: AgentSessionJournalStore
  routing: CodexSessionRouting
  connection: Pick<CodexAppServerConnection, 'respond'> | null
  target: { itemId: string; kind: 'approval' | 'question'; expectedRevision: number }
  response: AgentSessionPromptResponse
  resolvedBy: string
  now: () => number
  published: (batch: AgentSessionJournalBatch) => void
}): CodexPromptOutcome {
  const { store, routing, target, response } = input
  const item = store.item(target.itemId)
  if (!item || item.body.kind !== target.kind) {
    return 'unknown-item'
  }
  if (item.body.resolution.state !== 'pending') {
    return 'already-resolved'
  }
  if (item.revision !== target.expectedRevision) {
    return 'stale'
  }
  const claim = input.connection ? routing.prompts.claim(target.itemId, target.kind) : null
  if (!claim || !input.connection) {
    return 'unknown-item'
  }
  let prepared
  try {
    prepared = prepareCodexPromptAnswer(claim.prompt, response)
  } catch {
    routing.prompts.releaseClaim(claim)
    return 'invalid-response'
  }
  try {
    const answers = response.kind === 'answers' ? response.answers : undefined
    const batch = store.write([
      {
        itemId: item.itemId,
        turnScope: item.turnScope!,
        body: {
          ...item.body,
          resolution: {
            state: 'resolved',
            selectedOptionId:
              response.kind === 'option' ? response.optionId : (answers?.[0]?.optionIds[0] ?? null),
            ...(answers ? { answers } : {}),
            ...(response.kind === 'option' && response.feedback
              ? { feedback: response.feedback }
              : {}),
            resolvedBy: input.resolvedBy,
            resolvedAt: input.now()
          }
        }
      }
    ])
    if (batch) {
      input.published(batch)
    }
    routing.translator.resolvePrompt(target.itemId)
    answerCodexPrompt(routing.prompts, input.connection, claim, prepared)
    return 'resolved'
  } catch (error) {
    routing.prompts.releaseClaim(claim)
    throw error
  }
}

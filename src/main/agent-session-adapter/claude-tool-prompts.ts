import type { CanUseTool, PermissionResult, PermissionUpdate } from '@anthropic-ai/claude-agent-sdk'
import type {
  AgentJournalApprovalItem,
  AgentJournalQuestionItem,
  AgentJournalResolution
} from '../../shared/agent-session/journal/agent-session-journal-types'
import type { AgentJournalTurnScope } from '../../shared/agent-session/journal/agent-session-journal-turn-scope'
import type { AgentSessionPromptResponse } from '../../shared/agent-session/requests/prompts/agent-session-question-answer'
import { claudeApprovalBody, claudeApprovalReply, promptText } from './claude-approval-prompts'
import type { ProjectedJournalRow } from './claude-sdk-journal-projection'
import { claudeQuestionBody, claudeQuestionReply } from './claude-question-prompts'

type PromptBody = AgentJournalApprovalItem | AgentJournalQuestionItem

type PendingPrompt = {
  body: PromptBody
  turnScope: AgentJournalTurnScope
  ask: { input: Record<string, unknown>; suggestions: PermissionUpdate[]; toolUseID: string }
  settle: (result: PermissionResult) => void
}

export type ToolPromptOutcome = 'resolved' | 'unknown-item' | 'invalid-response'

// Upstream v1.4.304's words for an ask nobody answered, so Claude waits instead of asking again.
function dismissal(body: PromptBody, toolUseID: string): PermissionResult {
  const message =
    body.kind === 'question'
      ? 'The user dismissed these questions without answering. End your turn and wait for them.'
      : body.subject?.kind === 'plan'
        ? 'The user dismissed this plan without approving it. End your turn and wait for them to say what to change.'
        : 'User denied this action.'
  return { behavior: 'deny', message, interrupt: true, toolUseID }
}

/** Claude's asks (tool approvals and AskUserQuestion) as journal rows; an answer settles the ask. */
export class ClaudeToolPrompts {
  private readonly pending = new Map<string, PendingPrompt>()

  constructor(
    private readonly publish: (rows: ProjectedJournalRow[]) => void,
    private readonly turnScope: () => AgentJournalTurnScope,
    private readonly now: () => number = Date.now
  ) {}

  readonly canUseTool: CanUseTool = (toolName, input, options) =>
    new Promise<PermissionResult>((resolve) => {
      const itemId = `claude-prompt:${options.toolUseID}`
      const body =
        (toolName === 'AskUserQuestion' ? claudeQuestionBody(input) : null) ??
        claudeApprovalBody(toolName, input, options)
      const turnScope = this.turnScope()
      const ask = { input, suggestions: options.suggestions ?? [], toolUseID: options.toolUseID }
      this.pending.set(itemId, { body, turnScope, ask, settle: resolve })
      this.publish([{ itemId, body, turnScope }])
      options.signal.addEventListener('abort', () => this.dismiss(itemId), { once: true })
    })

  respond(
    itemId: string,
    response: AgentSessionPromptResponse,
    resolvedBy: string
  ): ToolPromptOutcome {
    const pending = this.pending.get(itemId)
    if (!pending) {
      return 'unknown-item'
    }
    const { body, ask } = pending
    if (body.kind === 'approval' && response.kind === 'option') {
      const feedback = response.optionId === 'deny' ? promptText(response.feedback) : null
      const reply = claudeApprovalReply(body, ask, response.optionId, feedback)
      if (!reply) {
        return 'invalid-response'
      }
      this.finish(itemId, reply, {
        state: 'resolved',
        selectedOptionId: response.optionId,
        ...(feedback ? { feedback } : {}),
        resolvedBy
      })
      return 'resolved'
    }
    if (body.kind === 'question' && response.kind === 'answers') {
      const reply = claudeQuestionReply(ask, response.answers)
      if (!reply) {
        return 'invalid-response'
      }
      this.finish(itemId, reply, {
        state: 'resolved',
        selectedOptionId: null,
        answers: response.answers,
        resolvedBy
      })
      return 'resolved'
    }
    return 'invalid-response'
  }

  /** The chat ended: each open ask is cancelled, and Claude hears it was not answered. */
  cancelAll(): void {
    for (const itemId of this.pending.keys()) {
      this.dismiss(itemId)
    }
  }

  private dismiss(itemId: string): void {
    const pending = this.pending.get(itemId)
    if (pending) {
      this.finish(itemId, dismissal(pending.body, pending.ask.toolUseID), {
        state: 'cancelled',
        selectedOptionId: null,
        resolvedBy: null
      })
    }
  }

  private finish(
    itemId: string,
    reply: PermissionResult,
    resolution: Omit<AgentJournalResolution, 'resolvedAt'>
  ): void {
    const pending = this.pending.get(itemId)
    if (!pending) {
      return
    }
    this.pending.delete(itemId)
    const body = { ...pending.body, resolution: { ...resolution, resolvedAt: this.now() } }
    this.publish([{ itemId, body, turnScope: pending.turnScope }])
    pending.settle(reply)
  }
}

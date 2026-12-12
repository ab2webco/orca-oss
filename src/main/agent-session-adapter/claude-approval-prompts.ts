import type { CanUseTool, PermissionResult } from '@anthropic-ai/claude-agent-sdk'
import type {
  AgentJournalApprovalItem,
  AgentJournalPromptOption
} from '../../shared/agent-session/journal/agent-session-journal-types'
import type { AgentJournalPlanApprovalSubject } from '../../shared/agent-session/journal/agent-session-journal-approval-subject'
import type { AgentJournalTurnScope } from '../../shared/agent-session/journal/agent-session-journal-turn-scope'
import {
  formatToolInput,
  truncateToolDetail
} from '../../shared/native-chat/tools/native-chat-tool-summary'
import type { ProjectedJournalRow } from './claude-sdk-journal-projection'

type CanUseToolOptions = Parameters<CanUseTool>[2]

// The option ids and labels upstream v1.4.304's Claude chat offers, which its copied UI reads.
const APPROVAL_OPTIONS: readonly AgentJournalPromptOption[] = [
  { id: 'allow', label: 'Allow', intent: 'allow_once' },
  { id: 'allowForSession', label: 'Allow for this session', intent: 'allow_always' },
  { id: 'deny', label: 'Deny', intent: 'reject_once' }
]
const PLAN_APPROVAL_OPTIONS: readonly AgentJournalPromptOption[] = [
  { id: 'allow', label: 'Approve plan', intent: 'allow_once' },
  { id: 'deny', label: 'Keep planning', intent: 'reject_once' }
]
const DECLINED = 'The user declined this tool use.'

type PendingApproval = {
  body: AgentJournalApprovalItem
  turnScope: AgentJournalTurnScope
  input: Record<string, unknown>
  suggestions: CanUseToolOptions['suggestions']
  settle: (result: PermissionResult) => void
}

export type ApprovalResponse = { itemId: string; optionId: string; feedback?: string }

export type ApprovalResponseOutcome = 'resolved' | 'unknown-item' | 'unknown-option'

function text(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function planSubject(
  toolName: string,
  input: Record<string, unknown>
): AgentJournalPlanApprovalSubject | undefined {
  const plan = toolName === 'ExitPlanMode' ? text(input.plan) : null
  if (!plan) {
    return undefined
  }
  const filePath = text(input.planFilePath) ?? text(input.plan_file_path)
  return { kind: 'plan', text: plan, ...(filePath ? { filePath } : {}) }
}

export function claudeApprovalBody(
  toolName: string,
  input: Record<string, unknown>,
  options: Pick<
    CanUseToolOptions,
    'title' | 'displayName' | 'description' | 'decisionReason' | 'blockedPath'
  >
): AgentJournalApprovalItem {
  const subject = planSubject(toolName, input)
  const detail = truncateToolDetail(subject ? subject.text : formatToolInput(input))
  return {
    kind: 'approval',
    title: options.title ?? (subject ? 'Review proposed plan' : `Allow ${toolName}?`),
    ...(options.displayName ? { displayName: options.displayName } : {}),
    ...(subject ? {} : { toolName }),
    ...(options.description ? { description: options.description } : {}),
    ...(options.decisionReason ? { decisionReason: options.decisionReason } : {}),
    ...(options.blockedPath ? { blockedPath: options.blockedPath } : {}),
    ...(subject ? { subject } : {}),
    // Claude's deny carries a message, so the person's words reach the agent as its reason.
    declineFeedback: true,
    detail: detail || null,
    options: (subject ? PLAN_APPROVAL_OPTIONS : APPROVAL_OPTIONS).map((option) => ({ ...option })),
    resolution: { state: 'pending', selectedOptionId: null, resolvedBy: null, resolvedAt: null }
  }
}

/** Claude's tool permission asks as journal approval rows; a response settles the SDK's ask. */
export class ClaudeApprovalPrompts {
  private readonly pending = new Map<string, PendingApproval>()

  constructor(
    private readonly publish: (rows: ProjectedJournalRow[]) => void,
    private readonly turnScope: () => AgentJournalTurnScope,
    private readonly now: () => number = Date.now
  ) {}

  readonly canUseTool: CanUseTool = (toolName, input, options) =>
    new Promise<PermissionResult>((resolve) => {
      const itemId = `claude-approval:${options.toolUseID}`
      const body = claudeApprovalBody(toolName, input, options)
      const turnScope = this.turnScope()
      this.pending.set(itemId, {
        body,
        turnScope,
        input,
        suggestions: options.suggestions,
        settle: resolve
      })
      this.publish([{ itemId, body, turnScope }])
      options.signal.addEventListener(
        'abort',
        () =>
          this.finish(
            itemId,
            { state: 'cancelled', selectedOptionId: null },
            {
              behavior: 'deny',
              message: DECLINED,
              interrupt: true
            }
          ),
        { once: true }
      )
    })

  respond(response: ApprovalResponse, resolvedBy: string): ApprovalResponseOutcome {
    const pending = this.pending.get(response.itemId)
    if (!pending) {
      return 'unknown-item'
    }
    if (!pending.body.options.some((option) => option.id === response.optionId)) {
      return 'unknown-option'
    }
    const feedback = response.optionId === 'deny' ? text(response.feedback) : null
    const result: PermissionResult =
      response.optionId === 'deny'
        ? { behavior: 'deny', message: feedback ?? DECLINED }
        : {
            behavior: 'allow',
            updatedInput: pending.input,
            ...(response.optionId === 'allowForSession' && pending.suggestions
              ? { updatedPermissions: pending.suggestions }
              : {})
          }
    this.finish(
      response.itemId,
      {
        state: 'resolved',
        selectedOptionId: response.optionId,
        resolvedBy,
        ...(feedback ? { feedback } : {})
      },
      result
    )
    return 'resolved'
  }

  /** The chat ended: each open ask is cancelled and the agent hears a decline. */
  cancelAll(): void {
    for (const itemId of this.pending.keys()) {
      this.finish(
        itemId,
        { state: 'cancelled', selectedOptionId: null },
        {
          behavior: 'deny',
          message: DECLINED,
          interrupt: true
        }
      )
    }
  }

  private finish(
    itemId: string,
    resolution: Omit<AgentJournalApprovalItem['resolution'], 'resolvedAt' | 'resolvedBy'> & {
      resolvedBy?: string
    },
    result: PermissionResult
  ): void {
    const pending = this.pending.get(itemId)
    if (!pending) {
      return
    }
    this.pending.delete(itemId)
    const body: AgentJournalApprovalItem = {
      ...pending.body,
      resolution: {
        ...resolution,
        resolvedBy: resolution.resolvedBy ?? null,
        resolvedAt: this.now()
      }
    }
    this.publish([{ itemId, body, turnScope: pending.turnScope }])
    pending.settle(result)
  }
}

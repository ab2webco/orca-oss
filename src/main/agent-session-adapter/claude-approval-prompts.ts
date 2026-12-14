import type { CanUseTool, PermissionResult, PermissionUpdate } from '@anthropic-ai/claude-agent-sdk'
import type {
  AgentJournalApprovalItem,
  AgentJournalPromptOption
} from '../../shared/agent-session/journal/agent-session-journal-types'
import type { AgentJournalPlanApprovalSubject } from '../../shared/agent-session/journal/agent-session-journal-approval-subject'
import {
  formatToolInput,
  truncateToolDetail
} from '../../shared/native-chat/tools/native-chat-tool-summary'

type CanUseToolOptions = Parameters<CanUseTool>[2]

// The option ids, labels and replies upstream v1.4.304's Claude chat uses, which its copied UI reads.
const APPROVAL_OPTIONS: readonly AgentJournalPromptOption[] = [
  { id: 'allow', label: 'Allow', intent: 'allow_once' },
  { id: 'allowForSession', label: 'Allow for this session', intent: 'allow_always' },
  { id: 'deny', label: 'Deny', intent: 'reject_once' }
]
const PLAN_APPROVAL_OPTIONS: readonly AgentJournalPromptOption[] = [
  { id: 'allow', label: 'Approve plan', intent: 'allow_once' },
  { id: 'deny', label: 'Keep planning', intent: 'reject_once' }
]

export const PROMPT_PENDING = {
  state: 'pending',
  selectedOptionId: null,
  resolvedBy: null,
  resolvedAt: null
} as const

export function promptText(value: unknown): string | null {
  return typeof value === 'string' && value.trim() ? value.trim() : null
}

function planSubject(
  toolName: string,
  input: Record<string, unknown>
): AgentJournalPlanApprovalSubject | undefined {
  const plan = toolName === 'ExitPlanMode' ? promptText(input.plan) : null
  if (!plan) {
    return undefined
  }
  const filePath = promptText(input.planFilePath) ?? promptText(input.plan_file_path)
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
    resolution: { ...PROMPT_PENDING }
  }
}

/** The SDK reply for a decision on an approval row; null for a choice the row does not offer. */
export function claudeApprovalReply(
  body: AgentJournalApprovalItem,
  ask: { input: Record<string, unknown>; suggestions: PermissionUpdate[]; toolUseID: string },
  optionId: string,
  feedback: string | null
): PermissionResult | null {
  if (!body.options.some((option) => option.id === optionId)) {
    return null
  }
  const plan = body.subject?.kind === 'plan'
  if (optionId !== 'deny') {
    return {
      behavior: 'allow',
      updatedInput: ask.input,
      // Why session scope: Claude suggests rules for settings files; this choice must not persist them.
      ...(optionId === 'allowForSession' && !plan && ask.suggestions.length > 0
        ? {
            updatedPermissions: ask.suggestions.map(
              (rule): PermissionUpdate => ({ ...rule, destination: 'session' })
            )
          }
        : {}),
      toolUseID: ask.toolUseID
    }
  }
  const message =
    feedback !== null
      ? `The user ${plan ? 'asked you to keep planning' : 'denied this action'} and said:\n${feedback}`
      : plan
        ? 'The user asked you to keep planning. Revise the plan and call ExitPlanMode again.'
        : 'User denied this action.'
  return { behavior: 'deny', message, toolUseID: ask.toolUseID }
}

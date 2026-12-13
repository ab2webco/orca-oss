import { translate } from '@/i18n/i18n'
import {
  buildAskAnswerKeys,
  buildCodexAskAnswerKeys,
  formatAskAnswer,
  hasAskAnswer,
  parseAskFromStatus,
  registerQuestionTool,
  type AskAnswerKeyGroup,
  type AskAnswerSelection,
  type AskOption,
  type AskPrompt,
  type AskQuestion,
  type InteractiveQuestionParser
} from '../../../../shared/native-chat-ask'

export {
  buildAskAnswerKeys,
  buildCodexAskAnswerKeys,
  formatAskAnswer,
  hasAskAnswer,
  parseAskFromStatus,
  registerQuestionTool,
  type AskAnswerKeyGroup,
  type AskAnswerSelection,
  type AskOption,
  type AskPrompt,
  type AskQuestion,
  type InteractiveQuestionParser
}

export type ChatApproval = {
  title: string
  detail?: string
  /** True for an ExitPlanMode request; the card then shows the plan and the TUI's own menu rows. */
  isPlan?: boolean
  /** The plan an ExitPlanMode request asks to approve, shown in full on the card. */
  plan?: string
  options: { label: string; send: string }[]
}

const PLAN_TOOL = 'ExitPlanMode'

export type InteractivePromptCard =
  | { kind: 'question'; prompt: AskPrompt }
  | { kind: 'approval'; approval: ChatApproval }
  | null

const ESCAPE = String.fromCharCode(27)

/** Parse the desktop-only approval envelope; question parsing stays cross-platform. */
export function parseApprovalFromStatus(
  interactivePrompt: string | undefined | null
): ChatApproval | null {
  if (!interactivePrompt) {
    return null
  }
  let parsed: unknown
  try {
    parsed = JSON.parse(interactivePrompt)
  } catch {
    return null
  }
  if (!parsed || typeof parsed !== 'object') {
    return null
  }
  const approval = (parsed as { approval?: unknown }).approval
  if (!approval || typeof approval !== 'object') {
    return null
  }
  const tool = (approval as { tool?: unknown }).tool
  if (typeof tool !== 'string' || tool.length === 0) {
    return null
  }
  const summary = (approval as { summary?: unknown }).summary
  if (tool === PLAN_TOOL) {
    const plan = (approval as { plan?: unknown }).plan
    return {
      isPlan: true,
      title: translate('components.native-chat.approval.planTitle', 'Approve this plan?'),
      ...(typeof plan === 'string' && plan.length > 0 ? { plan } : {}),
      // Why digits 1 and ESC: Claude Code's first menu row approves; the card swaps in the menu it reads from the screen.
      options: [
        {
          label: translate('components.native-chat.approval.approvePlan', 'Approve plan'),
          send: '1'
        },
        {
          label: translate('components.native-chat.approval.keepPlanning', 'Keep planning'),
          send: ESCAPE
        }
      ]
    }
  }
  return {
    title: translate('components.native-chat.approval.title', 'Allow {{value0}}?', {
      value0: tool
    }),
    detail: typeof summary === 'string' && summary.length > 0 ? summary : undefined,
    options: [
      { label: translate('components.native-chat.approval.allow', 'Allow'), send: '1' },
      { label: translate('components.native-chat.approval.deny', 'Deny'), send: ESCAPE }
    ]
  }
}

export function parseInteractivePrompt(
  interactivePrompt: string | undefined | null,
  toolName?: string
): InteractivePromptCard {
  const prompt = parseAskFromStatus(interactivePrompt, toolName)
  if (prompt) {
    return { kind: 'question', prompt }
  }
  const approval = parseApprovalFromStatus(interactivePrompt)
  return approval ? { kind: 'approval', approval } : null
}

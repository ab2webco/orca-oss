import { useState } from 'react'
import { ClipboardList } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { translate } from '@/i18n/i18n'
import CommentMarkdown from '@/components/sidebar/CommentMarkdown'
import type { ChatApproval } from './native-chat-interactive-prompt'
import { planMenuOptionLabel, type NativeChatPlanMenu } from './native-chat-plan-menu'

function isTellClaudeRow(label: string): boolean {
  return label.replace(/\s+/g, '').toLowerCase().includes('tellclaude')
}

export type NativeChatPlanApprovalCardProps = {
  approval: ChatApproval
  /** The menu Claude Code is showing, when it could be read; the card falls back to approve / keep planning. */
  menu: NativeChatPlanMenu | null
  /** Writes the digit or ESC the TUI menu takes. */
  onChoose: (raw: string) => void
  /** Picks the feedback row, then types the text into the TUI's inline field. */
  onFeedback: (key: string, text: string) => void
}

/**
 * The plan Claude wants to run, with the TUI's own approval choices as buttons, so a plan can be
 * read and approved without opening the terminal (ORCA-1687, S1).
 */
export function NativeChatPlanApprovalCard({
  approval,
  menu,
  onChoose,
  onFeedback
}: NativeChatPlanApprovalCardProps): React.JSX.Element {
  const [feedbackKey, setFeedbackKey] = useState<string | null>(null)
  const [feedback, setFeedback] = useState('')
  // Why the fallback: until the TUI has drawn its menu (or when it cannot be read) the first row approves.
  const choices =
    menu?.options
      .filter((option) => option.kind === 'approve')
      .map((option) => ({ key: option.key, label: planMenuOptionLabel(option) })) ?? []
  if (choices.length === 0 && approval.options[0]) {
    choices.push({ key: approval.options[0].send, label: approval.options[0].label })
  }
  const feedbackOption = menu?.options.find(
    (option) => option.kind === 'feedback' && isTellClaudeRow(option.label)
  )
  const canSendFeedback = feedback.trim() !== ''

  return (
    <div className="shrink-0 bg-background" data-native-chat-plan-approval="">
      <div className="mx-auto w-full max-w-4xl px-3 pt-2 pb-1 sm:px-4">
        <div className="flex w-full flex-col gap-2 rounded-lg border border-input bg-card px-4 py-3 shadow-xs">
          <div className="flex items-center gap-2">
            <ClipboardList className="size-4 shrink-0 text-muted-foreground" />
            <p className="text-sm font-semibold text-foreground">{approval.title}</p>
          </div>
          {approval.plan ? (
            <div className="scrollbar-sleek max-h-72 overflow-y-auto rounded-md border border-border bg-background px-3 py-2 text-sm">
              <CommentMarkdown content={approval.plan} />
            </div>
          ) : null}
          {feedbackKey !== null ? (
            <div className="flex flex-col gap-2">
              <textarea
                autoFocus
                value={feedback}
                onChange={(event) => setFeedback(event.target.value)}
                placeholder={translate(
                  'components.native-chat.approval.feedbackPlaceholder',
                  'What should change in the plan?'
                )}
                aria-label={translate(
                  'components.native-chat.approval.feedbackPlaceholder',
                  'What should change in the plan?'
                )}
                className="min-h-16 w-full resize-none rounded-md border border-input bg-background px-2 py-1.5 text-sm outline-none focus-visible:ring-2 focus-visible:ring-ring"
              />
              <div className="flex gap-2">
                <Button
                  type="button"
                  size="sm"
                  disabled={!canSendFeedback}
                  onClick={() => onFeedback(feedbackKey, feedback)}
                >
                  {translate('components.native-chat.approval.sendFeedback', 'Send feedback')}
                </Button>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={() => setFeedbackKey(null)}
                >
                  {translate('components.native-chat.approval.back', 'Back')}
                </Button>
              </div>
            </div>
          ) : (
            <div className="flex flex-wrap gap-2">
              {choices.map((choice, index) => (
                <Button
                  key={choice.key}
                  type="button"
                  size="sm"
                  variant={index === 0 ? 'default' : 'outline'}
                  onClick={() => onChoose(choice.key)}
                >
                  {choice.label}
                </Button>
              ))}
              {feedbackOption ? (
                <Button
                  type="button"
                  size="sm"
                  variant="outline"
                  onClick={() => setFeedbackKey(feedbackOption.key)}
                >
                  {planMenuOptionLabel(feedbackOption)}
                </Button>
              ) : null}
              <Button
                type="button"
                size="sm"
                variant="ghost"
                onClick={() => onChoose(approval.options.at(-1)?.send ?? '')}
              >
                {translate('components.native-chat.approval.keepPlanning', 'Keep planning')}
              </Button>
            </div>
          )}
        </div>
      </div>
    </div>
  )
}

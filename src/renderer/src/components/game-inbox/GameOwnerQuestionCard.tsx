import React from 'react'
import { ExternalLink } from 'lucide-react'
import {
  gameOwnerQuestionTickets,
  type GameOwnerQuestion,
  type GameOwnerReply
} from '../../../../shared/orchestrator-game-owner-questions'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { formatUiRelativeTimeFromDate } from '@/i18n/relative-time-format'
import { translate } from '@/i18n/i18n'
import { cn } from '@/lib/utils'
import { TeamStatusMark } from '@/components/team-panel/TeamStatusMark'
import { Badge } from '@/components/ui/badge'
import { gameTeamAskOptionsOf } from '../../../../shared/orchestrator-game-team-ask'
import { GameTeamPostText } from './GameTeamPostText'

const isLink = (value: string): boolean => /^https?:\/\/\S+$/i.test(value)

function errorText(error: unknown): string {
  return error instanceof Error && error.message
    ? error.message
    : translate(
        'auto.components.game-inbox.GameOwnerQuestionCard.failed',
        'The answer was not sent.'
      )
}

/** One open question the lead asked the person: its options as buttons, or a typed answer. */
export function GameOwnerQuestionCard({
  question,
  placeholder,
  needsYou = false,
  onAnswer
}: {
  question: GameOwnerQuestion
  /** A narrow panel passes a shorter one so it is not cut mid-word. */
  placeholder?: string
  /** V28's "the one thing to act on": tinted, labelled, its first option filled. */
  needsYou?: boolean
  onAnswer: (reply: GameOwnerReply) => Promise<void>
}): React.JSX.Element {
  const [open, setOpen] = React.useState(false)
  const [text, setText] = React.useState('')
  const [sending, setSending] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const answerId = `game-owner-answer-${question.id}`

  const send = (reply: GameOwnerReply): void => {
    setSending(true)
    setError(null)
    onAnswer(reply)
      .catch((cause: unknown) => setError(errorText(cause)))
      .finally(() => setSending(false))
  }
  const typed = text.trim()
  // Why one by one: the host takes the option's number, so a dropped label must not shift the rest.
  const choices = question.options.map(
    (option) => gameTeamAskOptionsOf([option])[0] ?? { label: option, recommended: false }
  )
  const marked = choices.some((choice) => choice.recommended)

  return (
    <article
      className={cn(
        '@container space-y-3 rounded-xl border p-4 text-card-foreground',
        needsYou ? 'border-status-attention/30 bg-status-attention/10' : 'border-border bg-card'
      )}
      data-game-owner-question={question.id}
      data-needs-you={needsYou ? 'true' : undefined}
    >
      <div className="flex min-w-0 items-center gap-2 text-xs text-muted-foreground">
        {needsYou ? (
          <span className="inline-flex shrink-0 items-center gap-1.5 font-medium text-status-attention">
            <TeamStatusMark status="attention" />
            {translate('auto.components.game-inbox.GameOwnerQuestionCard.needsYou', 'Needs you')}
          </span>
        ) : null}
        {question.ticket ? (
          <span
            className={cn(
              'shrink-0 font-mono font-medium text-foreground',
              needsYou && 'ml-auto text-muted-foreground'
            )}
          >
            {gameOwnerQuestionTickets(question).join(', ')}
          </span>
        ) : null}
        {needsYou ? null : (
          <span className="truncate">{formatUiRelativeTimeFromDate(question.askedAt)}</span>
        )}
      </div>
      <GameTeamPostText text={question.question} />
      {question.context ? (
        isLink(question.context) ? (
          <Button
            type="button"
            variant="link"
            size="xs"
            className="h-auto max-w-full justify-start gap-1 p-0 text-xs has-[>svg]:px-0"
            onClick={() => void window.api.shell.openUrl(question.context ?? '')}
          >
            <ExternalLink className="size-3 shrink-0" />
            <span className="truncate">{question.context}</span>
          </Button>
        ) : (
          <p className="text-xs break-words text-muted-foreground">{question.context}</p>
        )
      ) : null}
      <div className="flex flex-wrap items-center gap-2">
        {choices.map((choice, index) => (
          <Button
            key={choice.label}
            type="button"
            variant={
              needsYou
                ? (marked ? choice.recommended : index === 0)
                  ? 'default'
                  : 'secondary'
                : 'outline'
            }
            size="sm"
            className="h-auto min-h-8 max-w-full gap-1.5 py-1.5 text-left whitespace-normal"
            disabled={sending}
            data-recommended={choice.recommended ? '' : undefined}
            data-question-answer=""
            onClick={() => send({ option: index + 1 })}
          >
            {choice.label}
            {choice.recommended ? (
              <Badge variant="secondary" className="shrink-0 px-1.5 py-0 text-[10px]">
                {translate(
                  'auto.components.game-inbox.GameTeamAskAnswer.recommended',
                  'Recommended'
                )}
              </Badge>
            ) : null}
          </Button>
        ))}
        {/* Why behind a button (ORCA-1095): V28's card is the question and its options; typing is the exception. */}
        {open ? null : (
          <Button
            type="button"
            variant="ghost"
            size="xs"
            data-question-answer={choices.length > 0 ? undefined : ''}
            onClick={() => setOpen(true)}
          >
            {choices.length > 0
              ? translate('auto.components.game-inbox.GameTeamAskAnswer.other', 'Other')
              : translate('teamPanel.inbox.answer', 'Answer')}
          </Button>
        )}
      </div>
      {/* Why stacked in a narrow card: beside Send, the placeholder is cut mid-word at 320px. */}
      {open ? (
        <form
          className="flex flex-col gap-2 @xs:flex-row @xs:items-center"
          onSubmit={(event) => {
            event.preventDefault()
            if (typed) {
              send({ text: typed })
            }
          }}
        >
          <label htmlFor={answerId} className="sr-only">
            {translate(
              'auto.components.game-inbox.GameOwnerQuestionCard.yourAnswer',
              'Your answer'
            )}
          </label>
          <Input
            id={answerId}
            autoFocus
            data-question-answer={choices.length > 0 ? undefined : ''}
            value={text}
            disabled={sending}
            placeholder={
              placeholder ??
              translate(
                'auto.components.game-inbox.GameOwnerQuestionCard.placeholder',
                'Answer in your own words'
              )
            }
            className="h-8 min-w-0 text-sm @xs:flex-1"
            onChange={(event) => setText(event.target.value)}
          />
          <Button type="submit" size="sm" className="self-end" disabled={sending || !typed}>
            {translate('auto.components.game-inbox.GameOwnerQuestionCard.send', 'Send')}
          </Button>
        </form>
      ) : null}
      {error ? (
        <p role="alert" className="text-xs break-words text-destructive">
          {error}
        </p>
      ) : null}
    </article>
  )
}

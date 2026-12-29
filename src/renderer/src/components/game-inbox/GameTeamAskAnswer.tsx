import React from 'react'
import { Button } from '@/components/ui/button'
import { Badge } from '@/components/ui/badge'
import { translate } from '@/i18n/i18n'
import { gameTeamAskOptionsOf } from '../../../../shared/orchestrator-game-team-ask'
import { GameMemberOverride } from './GameMemberReplyForm'

function errorText(error: unknown): string {
  return error instanceof Error && error.message
    ? error.message
    : translate('auto.components.game-inbox.GameMemberReplyForm.failed', 'The reply was not sent.')
}

/**
 * How the person answers a waiting question (ORCA-1754): the asker's options as buttons, its
 * recommended one marked, and their own words behind Other; with no options, Answer opens the field.
 */
export function GameTeamAskAnswer({
  id,
  ticket,
  options,
  placeholder,
  onReply
}: {
  id: string
  ticket: string
  options: readonly string[] | undefined
  placeholder: string
  onReply: (text: string) => Promise<void>
}): React.JSX.Element {
  const [sending, setSending] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  const choices = gameTeamAskOptionsOf(options)
  const choose = (option: string): void => {
    setSending(true)
    setError(null)
    onReply(option)
      .catch((cause: unknown) => setError(errorText(cause)))
      .finally(() => setSending(false))
  }
  return (
    <div className="flex flex-col gap-1.5 pt-1" data-team-ask-answer={id}>
      {/* Why basis-full on a div: Other sits beside the options, its opened field below them. */}
      <div className="flex flex-wrap items-center gap-1.5 [&>div]:basis-full">
        {choices.map((choice) => (
          <Button
            key={choice.label}
            type="button"
            variant={choice.recommended ? 'default' : 'secondary'}
            size="sm"
            className="h-auto min-h-8 max-w-full gap-1.5 py-1.5 text-left whitespace-normal break-words"
            disabled={sending}
            data-team-inbox-option={choice.label}
            data-question-answer=""
            data-recommended={choice.recommended ? '' : undefined}
            onClick={() => choose(choice.label)}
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
        <GameMemberOverride
          id={id}
          ticket={ticket}
          placeholder={placeholder}
          answer={choices.length === 0}
          label={
            choices.length > 0
              ? translate('auto.components.game-inbox.GameTeamAskAnswer.other', 'Other')
              : translate('teamPanel.inbox.answer', 'Answer')
          }
          onReply={onReply}
        />
      </div>
      {error ? (
        <p role="alert" className="text-xs break-words text-destructive">
          {error}
        </p>
      ) : null}
    </div>
  )
}

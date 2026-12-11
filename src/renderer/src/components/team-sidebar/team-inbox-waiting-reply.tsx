import React from 'react'
import { translate } from '@/i18n/i18n'
import { Button } from '@/components/ui/button'
import { GameMemberOverride } from '@/components/game-inbox/GameMemberReplyForm'
import { TeamInboxDismiss } from '@/components/team-panel/team-panel-inbox-dismiss'
import type { GameWaitingItem } from '../../../../shared/orchestrator-game-inbox-threads'

function errorText(error: unknown): string {
  return error instanceof Error && error.message
    ? error.message
    : translate('auto.components.game-inbox.GameMemberReplyForm.failed', 'The reply was not sent.')
}

/** How the person settles what a member asked the lead: Dismiss when stuck, else a choice or their own answer. */
export function TeamInboxWaitingReply({
  item,
  placeholder,
  onReply,
  onDismiss
}: {
  item: GameWaitingItem
  placeholder: string
  onReply: (text: string) => Promise<void>
  onDismiss: (note: string) => Promise<void>
}): React.JSX.Element {
  const [sending, setSending] = React.useState(false)
  const [error, setError] = React.useState<string | null>(null)
  // Why no Answer on a stuck row: the reply would be refused or reach nobody (ORCA-1482).
  if (item.stuck) {
    return <TeamInboxDismiss id={item.id} reason={item.stuck} onDismiss={onDismiss} />
  }
  const choose = (option: string): void => {
    setSending(true)
    setError(null)
    onReply(option)
      .catch((cause: unknown) => setError(errorText(cause)))
      .finally(() => setSending(false))
  }
  return (
    <div className="flex flex-col gap-1.5 pt-1" data-team-inbox-waiting-reply={item.id}>
      {/* Why basis-full on a div: Answer sits beside the options, its opened reply box below them. */}
      <div className="flex flex-wrap items-center gap-1.5 [&>div]:basis-full">
        {(item.options ?? []).map((option, index) => (
          <Button
            key={option}
            type="button"
            variant={index === 0 ? 'default' : 'secondary'}
            size="sm"
            className="h-auto min-h-8 max-w-full py-1.5 text-left whitespace-normal break-words"
            disabled={sending}
            data-team-inbox-option={option}
            onClick={() => choose(option)}
          >
            {option}
          </Button>
        ))}
        <GameMemberOverride
          id={item.id}
          ticket={item.ticket}
          placeholder={placeholder}
          label={translate('teamPanel.inbox.answer', 'Answer')}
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

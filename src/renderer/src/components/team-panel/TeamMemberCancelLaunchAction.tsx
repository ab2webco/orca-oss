import { useState } from 'react'
import { Button } from '@/components/ui/button'
import { translate } from '@/i18n/i18n'
import type { TeamMemberCard } from '../../../../shared/team-panel-model-types'
import { useTeamLeadPrompt } from './use-team-lead-prompt'

/** The lead's turn the queued card's Cancel launch sends. */
export function gameCancelLaunchPromptOf(card: { name: string; ticket: string }): string {
  return `Cancel the queued launch of ${card.name} with \`orca game cancel-launch ${card.ticket}\` and tell me only the result.`
}

/** A queued card's Cancel launch: asks first, then has the lead run `orca game cancel-launch` (ORCA-1480). */
export function TeamMemberCancelLaunchAction({
  card
}: {
  card: Pick<TeamMemberCard, 'paneKey' | 'name' | 'condition' | 'ticket'>
}): React.JSX.Element | null {
  const send = useTeamLeadPrompt()
  const [confirming, setConfirming] = useState(false)
  const ticket = card.ticket?.identifier
  // Why hidden: with no lead pane nothing would run it, and only a queued launch can be cancelled.
  if (!send || card.condition !== 'queued' || !ticket) {
    return null
  }
  const label = translate('teamPanel.card.cancelLaunch', 'Cancel launch')
  if (!confirming) {
    return (
      <Button
        data-team-cancel-launch=""
        variant="ghost"
        size="xs"
        className="w-max text-muted-foreground"
        onClick={() => setConfirming(true)}
      >
        {label}
      </Button>
    )
  }
  return (
    <div
      data-team-cancel-launch-confirm=""
      role="group"
      className="flex flex-wrap items-center gap-2"
    >
      <span className="min-w-0 flex-[1_1_140px] break-words text-xs text-foreground">
        {translate(
          'teamPanel.card.cancelLaunchConfirm',
          'Cancel the launch of {{name}}? It leaves the queue and never starts; launch it again later if needed.',
          { name: card.name }
        )}
      </span>
      <Button
        variant="destructive"
        size="xs"
        onClick={() => {
          setConfirming(false)
          void send(
            `cancel-launch:${ticket}`,
            gameCancelLaunchPromptOf({ name: card.name, ticket }),
            `${label} ${card.name}`
          )
        }}
      >
        {label}
      </Button>
      <Button variant="ghost" size="xs" onClick={() => setConfirming(false)}>
        {translate('teamPanel.card.cancelLaunchKeep', 'Keep it queued')}
      </Button>
    </div>
  )
}

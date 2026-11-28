import { Button } from '@/components/ui/button'
import { translate } from '@/i18n/i18n'
import { gameMovePromptOf } from '../../../../shared/orchestrator-game-move-prompt'
import { useTeamLeadPrompt } from './use-team-lead-prompt'

/** A stopped member's Move: has the lead run `orca game move` onto another account (ORCA-1487). */
export function TeamMemberMoveAction({
  name,
  ticket
}: {
  name: string
  ticket: string
}): React.JSX.Element | null {
  const send = useTeamLeadPrompt()
  // Why hidden: with no lead pane nothing would run it.
  if (!send) {
    return null
  }
  const label = translate('teamPanel.card.moveAccount', 'Move to another account')
  return (
    <Button
      data-team-move=""
      size="xs"
      className="w-max max-w-full whitespace-normal break-words text-left"
      onClick={() =>
        void send(`move:${ticket}`, gameMovePromptOf({ name, ticket }), `${label}: ${name}`)
      }
    >
      {label}
    </Button>
  )
}

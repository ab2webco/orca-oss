import React from 'react'
import { GameTeamAskAnswer } from '@/components/game-inbox/GameTeamAskAnswer'
import { TeamInboxDismiss } from '@/components/team-panel/team-panel-inbox-dismiss'
import type { GameWaitingItem } from '../../../../shared/orchestrator-game-inbox-threads'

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
  // Why no Answer on a stuck row: the reply would be refused or reach nobody (ORCA-1482).
  if (item.stuck) {
    return <TeamInboxDismiss id={item.id} reason={item.stuck} onDismiss={onDismiss} />
  }
  return (
    <div data-team-inbox-waiting-reply={item.id}>
      <GameTeamAskAnswer
        id={item.id}
        ticket={item.ticket}
        options={item.options}
        placeholder={placeholder}
        onReply={onReply}
      />
    </div>
  )
}

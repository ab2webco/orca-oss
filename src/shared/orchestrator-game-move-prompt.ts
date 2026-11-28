import type { TeamMemberCard } from './team-panel-model-types'

/** The ticket a card's Move names: only a member its account stopped, which `game move` takes by ticket (ORCA-1487). */
export function gameMoveTicketOf(
  card: Pick<TeamMemberCard, 'condition' | 'ticket'>
): string | null {
  return card.condition === 'limited' || card.condition === 'loggedOut'
    ? (card.ticket?.identifier ?? null)
    : null
}

/** The lead's turn the card's Move sends. */
export function gameMovePromptOf(card: { name: string; ticket: string }): string {
  return `Move the member ${card.name} off its stopped account with \`orca game move ${card.ticket}\` and tell me only the result.`
}

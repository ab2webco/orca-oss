import { duplicateTicketsOf } from './orchestrator-game-ticket-duplicates'
import type { GameAgent } from './orchestrator-game-state'
import type { TeamMemberCard } from './team-panel-model-types'

const whereOf = (card: TeamMemberCard): string =>
  card.host.kind === 'remote' ? `${card.name} on ${card.host.name}` : card.name

/** Marks the cards of a ticket two members hold, by the rule `game fleet` uses (ORCA-1839); `agents[i]` is `cards[i]`'s. */
export function withSameTicketCards(
  cards: TeamMemberCard[],
  agents: readonly GameAgent[]
): TeamMemberCard[] {
  const found = duplicateTicketsOf(
    cards.flatMap((card, at) => {
      const agent = agents[at]
      return agent && card.phase
        ? [
            {
              key: card.paneKey,
              ticket: card.ticket?.identifier ?? null,
              phase: card.phase,
              hookAt: agent.hookAt ?? 0,
              where: whereOf(card),
              ownWayOut: card.found || card.condition === 'startFailed' || card.condition === 'gone'
            }
          ]
        : []
    })
  )
  return cards.map((card) => {
    const one = found.get(card.paneKey)
    return one ? { ...card, sameTicketAs: { name: one.liveWhere, free: one.freeable } } : card
  })
}

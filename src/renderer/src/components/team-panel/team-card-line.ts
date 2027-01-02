import type { TeamLeadCard, TeamMemberCard } from '../../../../shared/team-panel-model-types'
import { translate } from '@/i18n/i18n'
import { teamLeadStatusOf, teamMemberStatusOf } from './team-agent-status'

/** A Team card's status line and whether it reads in the attention tone. */
export type TeamCardLine = { text: string; attention: boolean }

// Why one source: the sidebar row said 'Working' while this card said the lead asks you (ORCA-1366).
export function teamLeadCardLine(
  lead: Pick<TeamLeadCard, 'status' | 'ownerAsk' | 'liveAction' | 'condition' | 'waitingOn'>
): TeamCardLine {
  const view = teamLeadStatusOf(lead)
  const text = view.asks && view.line ? `${view.label} · ${view.line}` : (view.line ?? view.label)
  return { text, attention: view.asks }
}

/** A permission prompt is named, a stopped member's red CI says so; the question itself is in Needs you. */
export function teamMemberCardLine(
  card: Pick<
    TeamMemberCard,
    'status' | 'needsYou' | 'ask' | 'condition' | 'liveAction' | 'pr' | 'queue' | 'sameTicketAs'
  >
): TeamCardLine {
  const view = teamMemberStatusOf(card)
  const twin = card.sameTicketAs
  // Why not over a question: what the person must answer comes first; the second holder is only noise beside it.
  if (twin && !view.asks) {
    const held = twin.free
      ? translate(
          'teamPanel.status.sameTicketFree',
          'Ticket also held by {{name}}, the live one: Stop and remove frees this one',
          { name: twin.name }
        )
      : translate('teamPanel.status.sameTicket', 'Ticket also held by {{name}}', {
          name: twin.name
        })
    return { text: `${view.line ?? view.label} · ${held}`, attention: false }
  }
  return { text: view.line ?? view.label, attention: view.asks }
}

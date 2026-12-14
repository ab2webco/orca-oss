import { translate } from '@/i18n/i18n'
import type {
  TeamLeadCard,
  TeamMemberCard,
  TeamStatus
} from '../../../../shared/team-panel-model-types'
import { teamIdleCiOf } from '../../../../shared/team-member-shown-state'
import { teamAskText, teamConditionText } from './team-card-text'
import { teamActionWords } from './team-live-action-words'

/** One agent's status as every surface shows it: the mark's tone, a short label, and a human line. */
export type TeamAgentStatusView = {
  tone: TeamStatus
  label: string
  line: string | null
  /** The line asks something of the person. */
  asks: boolean
}

const waitingForYou = (): string => translate('teamPanel.condition.waiting', 'Waiting for you')

/** The lead's status, read by the left row, its Home and the scene alike. */
export function teamLeadStatusOf(
  lead: Pick<TeamLeadCard, 'status' | 'condition' | 'ownerAsk' | 'liveAction' | 'waitingOn'>
): TeamAgentStatusView {
  if (lead.ownerAsk) {
    return {
      tone: 'attention',
      label: waitingForYou(),
      line: lead.ownerAsk.ticket
        ? translate('teamPanel.status.questionOn', 'Question on {{ticket}}', {
            ticket: lead.ownerAsk.ticket
          })
        : null,
      asks: true
    }
  }
  const waitingOn = lead.waitingOn ?? 0
  // Why (ORCA-1205): a lead whose turn ended still coordinates while members work.
  const coordinating =
    !lead.liveAction && waitingOn > 0 && (lead.condition === 'idle' || lead.condition === 'done')
  // Why: a lead whose turn ended sits at its prompt, ready for the next; 'Done' read as finished for good.
  const atPrompt = !lead.liveAction && (lead.condition === 'idle' || lead.condition === 'done')
  return {
    tone: lead.status,
    label: atPrompt
      ? translate('teamPanel.lead.ready', 'Ready')
      : teamConditionText(lead.condition),
    line: coordinating
      ? waitingOn === 1
        ? translate('teamPanel.lead.waitingOnOne', 'Waiting on 1 agent')
        : translate('teamPanel.lead.waitingOnMany', 'Waiting on {{count}} agents', {
            count: waitingOn
          })
      : teamActionWords(lead.liveAction),
    asks: false
  }
}

/** A member's status, read by its left row, the lead's Home and its own Home alike. */
export function teamMemberStatusOf(
  member: Pick<
    TeamMemberCard,
    'status' | 'condition' | 'needsYou' | 'ask' | 'liveAction' | 'pr' | 'queue'
  >
): TeamAgentStatusView {
  if (member.needsYou) {
    return { tone: 'attention', label: waitingForYou(), line: teamAskText(member.ask), asks: true }
  }
  if (member.condition === 'queued' && member.queue) {
    return {
      tone: member.status,
      label: teamConditionText('queued'),
      line: translate('teamPanel.card.queuedOn', 'Queued #{{position}} · waiting on {{reason}}', {
        position: member.queue.position,
        reason: member.queue.waitingOn
      }),
      asks: false
    }
  }
  const ci = teamIdleCiOf(member)
  return {
    tone: member.status,
    label: teamConditionText(member.condition),
    line:
      ci === 'failure'
        ? translate('teamPanel.card.ciFailed', 'CI failing')
        : ci === 'pending'
          ? translate('teamPanel.card.ciRunning', 'CI running')
          : teamActionWords(member.liveAction),
    asks: ci === 'failure'
  }
}

/** The mark's tone for a team row, from the same reading as its line. */
export function teamAgentToneOf(
  row: { role: 'lead'; card: TeamLeadCard } | { role: 'member'; card: TeamMemberCard }
): TeamStatus {
  return row.role === 'lead' ? teamLeadStatusOf(row.card).tone : teamMemberStatusOf(row.card).tone
}

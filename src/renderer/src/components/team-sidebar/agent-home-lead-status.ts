import { translate } from '@/i18n/i18n'
import { teamLeadStatusOf } from '@/components/team-panel/team-agent-status'
import type { TeamLeadCard } from '../../../../shared/team-panel-model-types'

/**
 * The lead's status under its name on its Home: one plain word or two (Working, Ready, Waiting for
 * you), a STOP's paused launches, or that Orca cannot see it running; never a ticket (ORCA-1652).
 */
export function leadHomeStatusOf(
  lead: Pick<
    TeamLeadCard,
    'status' | 'condition' | 'ownerAsk' | 'liveAction' | 'waitingOn' | 'unproven'
  >,
  stopped: boolean
): { text: string; asks: boolean } {
  if (stopped) {
    return { text: translate('teamPanel.stopped.launchesPaused', 'Launches paused'), asks: false }
  }
  if (lead.unproven) {
    return { text: translate('teamPanel.lead.notSeenRunning', 'Not seen running'), asks: false }
  }
  const view = teamLeadStatusOf(lead)
  return { text: view.label, asks: view.asks }
}

import { translate } from '@/i18n/i18n'
import { teamLeadStatusOf } from '@/components/team-panel/team-agent-status'
import type { TeamLeadCard, TeamPanelGameModel } from '../../../../shared/team-panel-model-types'

/**
 * The lead's status under its name on its Home: one plain word or two (Working, Ready, Waiting for
 * you), a STOP's paused launches, or that Orca cannot see it running; never a ticket (ORCA-1652).
 */
export function leadHomeStatusOf(
  lead: Pick<
    TeamLeadCard,
    'status' | 'condition' | 'ownerAsk' | 'liveAction' | 'waitingOn' | 'unproven'
  >,
  stopped: Pick<NonNullable<TeamPanelGameModel['stopped']>, 'since' | 'by'> | null,
  leadName: string | null = null
): { text: string; asks: boolean } {
  if (stopped) {
    return { text: pausedText(stopped, leadName), asks: false }
  }
  if (lead.unproven) {
    return { text: translate('teamPanel.lead.notSeenRunning', 'Not seen running'), asks: false }
  }
  const view = teamLeadStatusOf(lead)
  return { text: view.label, asks: view.asks }
}

function pausedText(
  stopped: Pick<NonNullable<TeamPanelGameModel['stopped']>, 'since' | 'by'>,
  leadName: string | null
): string {
  const paused = translate('teamPanel.stopped.launchesPaused', 'Launches paused')
  const by = stopped.by === 'lead' && leadName ? leadName : stopped.by
  if (!by) {
    return paused
  }
  const at = stopped.since ? new Date(stopped.since) : null
  const time =
    at && !Number.isNaN(at.getTime())
      ? at.toLocaleTimeString(undefined, { hour: '2-digit', minute: '2-digit' })
      : null
  return time
    ? translate('teamPanel.stopped.pausedByAt', '{{paused}} · by {{by}}, {{time}}', {
        paused,
        by,
        time
      })
    : translate('teamPanel.stopped.pausedBy', '{{paused}} · by {{by}}', { paused, by })
}

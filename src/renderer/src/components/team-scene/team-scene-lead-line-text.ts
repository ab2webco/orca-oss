import { translate } from '@/i18n/i18n'
import type { Office3dHoldNote } from '../../../../shared/team-scene/team-office3d-trip'

/** The lead's line on a visit: the member's name and the real reason it came (owner, ORCA-1692). */
export function teamSceneLeadLineText(reason: Office3dHoldNote['reason'], name: string): string {
  if (reason === 'joined') {
    return translate('teamPanel.leadVisit.joined', 'Welcome, {{name}}. Here is your brief.', {
      name
    })
  }
  if (reason === 'ciRed') {
    return translate('teamPanel.leadVisit.ciRed', "{{name}}, your CI is red. Let's look.", {
      name
    })
  }
  return translate('teamPanel.leadVisit.asked', '{{name}}, I saw your question.', { name })
}

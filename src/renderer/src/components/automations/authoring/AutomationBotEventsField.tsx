// ORCA-1718 stand-in: our build has no bot automations, so an event reads by its name, subject and text alone.
import { translate } from '@/i18n/i18n'
import {
  isConnectorTrigger,
  isWebhookTrigger,
  type AutomationEventTrigger
} from '../../../../../shared/automation-event-triggers'
import { eventLabel } from '../../bots/bot-automation-when'

/** "On a Slack message · containing “deploy”": one event, by name. */
export function eventTriggerLine(trigger: AutomationEventTrigger): string {
  const rule = isConnectorTrigger(trigger) ? trigger : null
  const webhook = isWebhookTrigger(trigger) ? trigger : null
  const contains = rule?.textContains ?? webhook?.textContains
  return [
    eventLabel(trigger),
    ...(webhook?.subject
      ? [
          translate('automations.botEvents.subject', 'on {{subject}}', {
            subject: webhook.subject
          })
        ]
      : []),
    ...(rule?.onOwnerMessage
      ? [translate('automations.botEvents.onOwnerMessage', 'on your messages')]
      : []),
    ...(contains
      ? [
          translate('automations.botEvents.contains', 'containing “{{text}}”', {
            text: contains
          })
        ]
      : [])
  ].join(' · ')
}

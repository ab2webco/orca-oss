// ORCA-1718 stand-in: upstream's schedule wording, with its weekday names read here from Intl.
import {
  formatAutomationScheduleTime,
  type AutomationScheduleDescriptor
} from '../../../../../shared/automations/scheduling/automation-schedules'
import { getIntlLocale, translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'

// 2026-01-04 is Sunday: cron/RRULE count weekdays from Sunday whatever the locale's first day.
const SUNDAY_UTC_MS = Date.UTC(2026, 0, 4)
const DAY_MS = 24 * 60 * 60 * 1000

function weekdayName(dayOfWeek: number, intlLocale: string = getIntlLocale()): string {
  return new Intl.DateTimeFormat(intlLocale, { weekday: 'long', timeZone: 'UTC' }).format(
    new Date(SUNDAY_UTC_MS + dayOfWeek * DAY_MS)
  )
}

/** Translate whole schedule sentences for locale grammar; the shared English formatter also serves the CLI. */
export function formatUiAutomationScheduleDescriptor(
  descriptor: AutomationScheduleDescriptor,
  t: Translate = translate,
  intlLocale?: string
): string {
  if (descriptor.kind === 'invalid') {
    return t('auto.components.automations.automation.schedule.label.086a5a9fe2', 'Invalid schedule')
  }
  if (descriptor.kind === 'custom') {
    if (descriptor.expression) {
      return descriptor.expression
    }
    return t('auto.components.automations.automation.schedule.label.ba20c92073', 'Custom schedule')
  }
  if (descriptor.kind === 'hourly') {
    return t(
      'auto.components.automations.automation.schedule.label.a95afb7483',
      'Hourly at :{{minute}}',
      { minute: String(descriptor.minute).padStart(2, '0') }
    )
  }
  const time = formatAutomationScheduleTime(descriptor.hour, descriptor.minute)
  if (descriptor.kind === 'daily') {
    return t(
      'auto.components.automations.automation.schedule.label.280ccd2701',
      'Daily at {{time}}',
      { time }
    )
  }
  if (descriptor.kind === 'weekdays') {
    return t(
      'auto.components.automations.automation.schedule.label.3f1422adc1',
      'Weekdays at {{time}}',
      { time }
    )
  }
  return t(
    'auto.components.automations.automation.schedule.label.cc71e252ba',
    '{{day}}s at {{time}}',
    { day: weekdayName(descriptor.dayOfWeek, intlLocale), time }
  )
}

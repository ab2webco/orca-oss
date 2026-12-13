// ORCA-1718 stand-in: upstream's wait time wording, formatted in the UI locale without upstream's formatter cache.
import { getIntlLocale } from '@/i18n/i18n'
import { botWaitTimeFormat } from '../../../../shared/bots/bot-row-line'

/** "2:14 AM" today, "Fri 5 PM" within the week, "Nov 14, 5 PM" further; minutes only off the hour. */
export function formatWaitTime(at: number, now = Date.now()): string {
  return new Intl.DateTimeFormat(getIntlLocale(), botWaitTimeFormat(at, now)).format(at)
}

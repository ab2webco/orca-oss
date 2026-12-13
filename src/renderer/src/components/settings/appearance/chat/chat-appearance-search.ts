// ORCA-1718 stand-in: the chat appearance words upstream's chat settings button shows; our settings
// search has no chat appearance section yet.
import { translate } from '@/i18n/i18n'
import type { Translate } from '@/i18n/use-translate'

export function chatTerminalControlledHint(t: Translate = translate): string {
  return t('settings.appearance.chat.terminalControlledHint', 'Set by terminal interface.')
}

export function getChatWidthOptions(t: Translate = translate) {
  return [
    {
      value: 'comfortable',
      label: t('settings.appearance.chat.comfortable', 'Comfortable')
    },
    { value: 'wide', label: t('settings.appearance.chat.wide', 'Wide') },
    { value: 'full', label: t('settings.appearance.chat.full', 'Full') }
  ] as const
}

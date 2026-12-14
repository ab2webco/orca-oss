import { I18nManager, Platform, Settings } from 'react-native'
import { normalizeSupportedUiLocale, type SupportedUiLocale } from '../../../src/shared/ui-locale'

/** The phone's first preferred language, such as 'es-ES'; undefined when the platform will not say. */
export function deviceLanguageTag(): string | undefined {
  try {
    // Why the preference list on iOS: the app ships no .lproj, so NSLocale reports English for it whatever the phone's language.
    if (Platform.OS === 'ios') {
      const languages: unknown = Settings.get('AppleLanguages')
      if (Array.isArray(languages) && typeof languages[0] === 'string') {
        return languages[0]
      }
    }
    const constants = I18nManager.getConstants?.() as { localeIdentifier?: unknown } | undefined
    return typeof constants?.localeIdentifier === 'string' ? constants.localeIdentifier : undefined
  } catch {
    return undefined
  }
}

let cached: SupportedUiLocale | null = null

/** The language of the phone's own words: Spanish on a phone set to Spanish, English otherwise. */
export function deviceUiLocale(): SupportedUiLocale {
  cached ??= normalizeSupportedUiLocale(deviceLanguageTag())
  return cached
}

// Why: upstream v1.4.304's type covers ours, so our code and the copied chat code share it (ORCA-1718).
import type { UiLanguage } from './i18n/ui-language'
export const UI_LANGUAGE_SYSTEM = 'system'
export const UI_LANGUAGE_ENGLISH = 'en'
export const UI_LANGUAGE_SPANISH = 'es'

export type BuiltInUiLanguage =
  | typeof UI_LANGUAGE_SYSTEM
  | typeof UI_LANGUAGE_ENGLISH
  | typeof UI_LANGUAGE_SPANISH

export type PluginUiLanguage = `plugin:${string}`
export type { UiLanguage }

const UI_LANGUAGE_VALUES = new Set<BuiltInUiLanguage>([
  UI_LANGUAGE_SYSTEM,
  UI_LANGUAGE_ENGLISH,
  UI_LANGUAGE_SPANISH
])

// Why: Orca Lab dropped these UI languages (ORCA-596); a user who picked one keeps an explicit choice.
const REMOVED_UI_LANGUAGES = new Set(['zh', 'ko', 'ja'])

const PLUGIN_UI_LANGUAGE_RE =
  /^plugin:[a-z0-9]+(?:-[a-z0-9]+)*\.[a-z0-9]+(?:-[a-z0-9]+)*\/[a-z]{2,3}(?:-[a-z0-9]{2,8})*$/i

export function isPluginUiLanguage(value: unknown): value is PluginUiLanguage {
  return typeof value === 'string' && PLUGIN_UI_LANGUAGE_RE.test(value)
}

export function normalizeUiLanguage(value: unknown): UiLanguage {
  if (isPluginUiLanguage(value)) {
    return value
  }
  if (typeof value === 'string' && REMOVED_UI_LANGUAGES.has(value)) {
    return UI_LANGUAGE_ENGLISH
  }
  return UI_LANGUAGE_VALUES.has(value as BuiltInUiLanguage)
    ? (value as BuiltInUiLanguage)
    : UI_LANGUAGE_SYSTEM
}

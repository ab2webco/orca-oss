// Why: the app follows the host's language, so a Spanish host rendered specs in Spanish (ORCA-1567).
// A spec that tests another language sets `uiLanguage`, its own `--lang` or its own locale env.
export const E2E_APP_LANG_SWITCH = '--lang=en-US'

export const E2E_APP_LOCALE_ENV: Readonly<Record<string, string>> = {
  LANG: 'en_US.UTF-8',
  LC_ALL: 'en_US.UTF-8',
  // Why: Chromium on Linux reads LANGUAGE before LC_ALL and LANG when no --lang is given.
  LANGUAGE: 'en_US:en'
}

export function withE2EAppLangSwitch(switches: readonly string[]): string[] {
  return switches.some((entry) => entry.startsWith('--lang='))
    ? [...switches]
    : [E2E_APP_LANG_SWITCH, ...switches]
}

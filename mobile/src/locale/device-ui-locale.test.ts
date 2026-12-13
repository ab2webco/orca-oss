import { beforeEach, describe, expect, it, vi } from 'vitest'

const native = vi.hoisted(() => ({
  os: 'ios' as string,
  appleLanguages: undefined as unknown,
  localeIdentifier: undefined as string | undefined,
  settingsThrows: false
}))

vi.mock('react-native', () => ({
  Platform: {
    get OS() {
      return native.os
    }
  },
  Settings: {
    get: (key: string) => {
      if (native.settingsThrows) {
        throw new Error('no settings module')
      }
      return key === 'AppleLanguages' ? native.appleLanguages : undefined
    }
  },
  I18nManager: { getConstants: () => ({ localeIdentifier: native.localeIdentifier }) }
}))

async function freshLocale(): Promise<string> {
  vi.resetModules()
  const { deviceUiLocale } = await import('./device-ui-locale')
  return deviceUiLocale()
}

describe('deviceUiLocale', () => {
  beforeEach(() => {
    native.os = 'ios'
    native.appleLanguages = undefined
    native.localeIdentifier = undefined
    native.settingsThrows = false
  })

  it("reads an iPhone's first preferred language, not the app's English-only NSLocale", async () => {
    native.appleLanguages = ['es-ES', 'es', 'en']
    native.localeIdentifier = 'en_ES'
    expect(await freshLocale()).toBe('es')
  })

  it("reads an Android phone's locale", async () => {
    native.os = 'android'
    native.localeIdentifier = 'es_MX'
    expect(await freshLocale()).toBe('es')
  })

  it('stays English for a language the app has no words for', async () => {
    native.appleLanguages = ['fr-FR', 'es']
    expect(await freshLocale()).toBe('en')
  })

  it('stays English when the phone will not say', async () => {
    native.settingsThrows = true
    expect(await freshLocale()).toBe('en')
  })
})

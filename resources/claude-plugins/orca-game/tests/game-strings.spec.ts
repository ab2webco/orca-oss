import { afterEach, describe, expect, it } from 'vitest'

import {
  CATALOGS,
  GAME_LOCALES,
  gameLocaleOf,
  gameStrings,
  localizedNameOf,
  setGameLocale,
  stringsOf
} from '../hooks/game-strings'

afterEach(() => setGameLocale('en'))

describe('gameLocaleOf', () => {
  it('takes the two languages Orca ships, in any case or padding', () => {
    expect(GAME_LOCALES).toEqual(['en', 'es'])
    expect(gameLocaleOf('es')).toBe('es')
    expect(gameLocaleOf(' ES ')).toBe('es')
    expect(gameLocaleOf('en')).toBe('en')
  })

  it('reads anything else as English', () => {
    expect(gameLocaleOf(undefined)).toBe('en')
    expect(gameLocaleOf(null)).toBe('en')
    expect(gameLocaleOf('')).toBe('en')
    expect(gameLocaleOf('fr')).toBe('en')
    expect(gameLocaleOf('es-MX')).toBe('en')
    // Why: Orca Lab dropped these UI languages (ORCA-596); an older Orca may still send them.
    expect(gameLocaleOf('ja')).toBe('en')
    expect(gameLocaleOf('ko')).toBe('en')
    expect(gameLocaleOf('zh')).toBe('en')
  })
})

describe('the catalog', () => {
  it('translates every text string in every language', () => {
    const keys = Object.keys(CATALOGS.en.text ?? {}).sort()
    expect(keys.length).toBeGreaterThan(20)
    for (const locale of GAME_LOCALES) {
      expect(Object.keys(CATALOGS[locale].text ?? {}).sort()).toEqual(keys)
    }
  })

  it('gives Spanish its own text and art over the English base', () => {
    expect(stringsOf('es').text).not.toEqual(stringsOf('en').text)
    expect(stringsOf('es').art).not.toEqual(stringsOf('en').art)
    expect(stringsOf('es').art.searchingCode).toBe('Buscando en el código')
  })

  it('speaks Spanish with tú and counts with the right plural', () => {
    const { text } = stringsOf('es')
    expect(text.teammates(1)).toBe('Equipo: 1 compañero')
    expect(text.teammates(3)).toBe('Equipo: 3 compañeros')
    expect(text.waiting(2)).toBe('2 te esperan')
    expect(text.waiting(1)).toBe('1 te espera')
  })

  it('shows a scene name in the launch language, else its English', () => {
    const name = { en: 'Squire', es: 'Escudero' }
    expect(localizedNameOf(name, 'es')).toBe('Escudero')
    expect(localizedNameOf({ en: 'Squire' }, 'es')).toBe('Squire')
    expect(localizedNameOf('Pilot', 'es')).toBe('Pilot')
    setGameLocale('es')
    expect(localizedNameOf(name)).toBe('Escudero')
  })

  it('serves the language the session was launched with', () => {
    expect(gameStrings().text.close).toBe('Close')
    setGameLocale('es')
    expect(gameStrings().text.close).toBe('Cerrar')
    expect(gameStrings().art.searchingCode).toBe('Buscando en el código')
  })
})

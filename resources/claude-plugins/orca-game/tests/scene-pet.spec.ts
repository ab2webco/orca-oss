import { afterEach, describe, expect, it } from 'vitest'

import { setGameLocale, stringsOf, GAME_LOCALES } from '../hooks/game-strings'

afterEach(() => setGameLocale('en'))

describe('the Pet words', () => {
  it('has its words in every language', () => {
    for (const locale of GAME_LOCALES) {
      const { text } = stringsOf(locale)
      expect(text.pet.length).toBeGreaterThan(0)
    }
  })
})

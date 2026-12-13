import { describe, expect, it } from 'vitest'

import { compareExtraction } from './verify-localization-extraction.mjs'

describe('verify-localization-extraction', () => {
  it('reports legacy drift without requiring a committed disposition database', () => {
    const result = compareExtraction(
      { menu: { open: 'Open now {{name}}' } },
      { menu: { open: 'Open {{name}}', legacy: 'Legacy copy' } }
    )

    expect(result.orphans).toEqual(['menu.legacy'])
    expect(result.fallbackDrift).toEqual(['menu.open'])
    expect(result.placeholderMismatches).toEqual([])
  })

  it('reports dynamic defaults without treating empty extractor values as catalog copy', () => {
    const result = compareExtraction(
      { menu: { dynamic: '' } },
      { menu: { dynamic: '{{count}} items' } }
    )

    expect(result.dynamicDefaults).toEqual(['menu.dynamic'])
    expect(result.fallbackDrift).toEqual([])
    expect(result.placeholderMismatches).toEqual([])
  })

  it('rejects undeclared keys even when their defaults are dynamic', () => {
    const result = compareExtraction({ menu: { dynamic: '' } }, {})

    expect(result.missingFromEnglish).toEqual(['menu.dynamic'])
  })

  it('rejects missing English declarations and incompatible placeholders', () => {
    const result = compareExtraction(
      {
        menu: {
          missing: 'Missing',
          open: 'Open {{name}}'
        }
      },
      { menu: { open: 'Open {{path}}' } }
    )

    expect(result.missingFromEnglish).toEqual(['menu.missing'])
    expect(result.placeholderMismatches).toEqual(['menu.open'])
  })

  it('ignores the empty key a <Trans defaults> without an i18nKey extracts as', () => {
    const result = compareExtraction({ '': '', menu: { open: 'Open' } }, { menu: { open: 'Open' } })

    expect(result.missingFromEnglish).toEqual([])
  })

  it('reads a default equal to its own key as dynamic, and no other default', () => {
    const result = compareExtraction(
      { chat: { count: 'chat.count', other: 'chat.count', plain: 'Plain' } },
      { chat: { count: '{{count}} chats', other: '{{count}} others', plain: '{{name}} plain' } }
    )

    expect(result.dynamicDefaults).toEqual(['chat.count'])
    expect(result.fallbackDrift).toEqual(['chat.other', 'chat.plain'])
    expect(result.placeholderMismatches).toEqual(['chat.other', 'chat.plain'])
  })

  it('still rejects an undeclared key whose default is its own key', () => {
    expect(compareExtraction({ chat: { count: 'chat.count' } }, {}).missingFromEnglish).toEqual([
      'chat.count'
    ])
  })
})

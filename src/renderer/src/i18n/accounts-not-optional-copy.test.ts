import { describe, expect, it } from 'vitest'
import { buildSettingsNavigationMetadata } from '../hooks/useSettingsNavigationMetadata'
import en from './locales/en.json'
import es from './locales/es.json'

function strings(node: unknown, path = ''): [string, string][] {
  if (typeof node === 'string') {
    return [[path, node]]
  }
  if (!node || typeof node !== 'object') {
    return []
  }
  return Object.entries(node).flatMap(([key, child]) =>
    strings(child, path ? `${path}.${key}` : key)
  )
}

// ORCA-1732: Orca Lab needs provider accounts (switching between them is core), so no copy may
// present them as optional.
describe('AI Provider Accounts are not optional', () => {
  it('has no Optional badge and no optional wording in the settings navigation', () => {
    const accounts = buildSettingsNavigationMetadata({
      isMac: false,
      isWindows: false,
      isWebClient: false,
      isDev: false,
      isLinearConnected: false,
      repos: []
    }).find((section) => section.id === 'accounts')
    expect(accounts).toBeDefined()
    expect(accounts?.badge).toBeUndefined()
    expect(accounts?.description).not.toMatch(/optional/i)
  })

  it.each([
    ['en', en, /\baccounts?\b/i, /\boptional\b/i],
    ['es', es, /\bcuentas?\b/i, /\bopcional\b/i]
  ] as const)('no %s string calls accounts optional', (_locale, catalog, account, optional) => {
    const offending = strings(catalog)
      .filter(([, text]) => account.test(text) && optional.test(text))
      .map(([key]) => key)
    expect(offending).toEqual([])
  })
})

import { describe, expect, it } from 'vitest'
import en from './locales/en.json'
import es from './locales/es.json'

function lookup(catalog: unknown, key: string): unknown {
  return key
    .split('.')
    .reduce<unknown>(
      (node, part) =>
        node && typeof node === 'object' ? (node as Record<string, unknown>)[part] : undefined,
      catalog
    )
}

// ORCA-1328 (L5): Settings > Agents and its capability sections read English in es.
// Why not 'Computer Use': es keeps it as the product name across its pane.
const KEYS = [
  'auto.components.settings.AgentCacheTimerSection.a137f8854d',
  'resumeVault.section.title',
  'resumeVault.section.description',
  'resumeVault.section.manage',
  'resumeVault.section.manageWithCount',
  'auto.components.settings.Settings.accountSwitchTitle',
  'auto.components.settings.Settings.accountSwitchDescription',
  'auto.hooks.useSettingsNavigationMetadata.accountSwitchTitle',
  'auto.hooks.useSettingsNavigationMetadata.accountSwitchDescription'
]

describe('Settings > Agents es copy', () => {
  it.each(KEYS)('%s is translated', (key) => {
    const english = lookup(en, key)
    const spanish = lookup(es, key)
    expect(typeof english).toBe('string')
    expect(typeof spanish).toBe('string')
    expect(spanish).not.toBe(english)
  })

  it("says 'agentes' in the permissions labels, not the English word", () => {
    expect(es.auto.components.settings.AgentsPane.agentPermissions).toBe('Permisos de los agentes')
    expect(es.auto.components.settings.AgentsPane.agentPermissionsInfo).not.toMatch(/Agents/)
  })

  it('translates every Agents pane line, so a new or missed key fails here', () => {
    // Why these: the same word in both languages.
    const same = new Set(['92033495ff', 'agentPermissionsYolo', 'agentPermissionsManual'])
    const english = en.auto.components.settings.AgentsPane as Record<string, string>
    const spanish = es.auto.components.settings.AgentsPane as Record<string, string>
    const untranslated = Object.keys(english).filter(
      (key) =>
        !same.has(key) &&
        (spanish[key] === undefined ||
          spanish[key] === english[key] ||
          /\bagents?\b/i.test(spanish[key]))
    )
    expect(untranslated).toEqual([])
  })

  // ORCA-1348: 'override del comando', 'prompts de permisos' and 'checks manuales' read half English.
  it('keeps no English word in the Agents pane lines', () => {
    const spanish = es.auto.components.settings.AgentsPane as Record<string, string>
    const mixed = Object.entries(spanish).filter(([, text]) =>
      /\b(override|prompts?|checks?)\b/i.test(text)
    )
    expect(mixed.map(([key]) => key)).toEqual([])
  })

  it('keeps placeholders the English source has', () => {
    expect(lookup(es, 'resumeVault.section.manageWithCount')).toContain('{{value0}}')
  })

  // ORCA-1148 (L5 remainder): the Account switching pane and the Preserved sessions sheet bodies.
  it.each([
    'resumeVault',
    'auto.components.settings.AccountSwitchAgentSkillPane',
    'auto.components.settings.accountSwitch.agent.skill.search',
    'auto.lib.accountSwitch.usage.examples'
  ])('translates every line under %s with its placeholders', (block) => {
    const english = flatten(lookup(en, block))
    const spanish = flatten(lookup(es, block))
    expect(Object.keys(english).length).toBeGreaterThan(0)
    const wrong = Object.entries(english).filter(([key, text]) => {
      const translated = spanish[key]
      return (
        translated === undefined ||
        translated === text ||
        placeholdersOf(translated) !== placeholdersOf(text)
      )
    })
    expect(wrong.map(([key]) => key)).toEqual([])
  })
})

function flatten(node: unknown, prefix = ''): Record<string, string> {
  if (typeof node === 'string') {
    return { [prefix]: node }
  }
  if (!node || typeof node !== 'object') {
    return {}
  }
  return Object.assign(
    {},
    ...Object.entries(node).map(([key, child]) => flatten(child, prefix ? `${prefix}.${key}` : key))
  )
}

function placeholdersOf(text: string): string {
  return (text.match(/\{\{\w+\}\}/g) ?? []).sort().join()
}

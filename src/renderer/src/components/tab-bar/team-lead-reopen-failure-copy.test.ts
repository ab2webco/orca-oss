import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import en from '../../i18n/locales/en.json'
import es from '../../i18n/locales/es.json'
import { teamLeadReopenFailureCopy } from './team-lead-reopen-failure-copy'

const english = en.newTabMenu.team as Record<string, string>
const spanish = es.newTabMenu.team as Record<string, string>

function keysUsed(): string[] {
  const source = readFileSync(join(__dirname, 'team-lead-reopen-failure-copy.ts'), 'utf8')
  return [...new Set([...source.matchAll(/'newTabMenu\.team\.(\w+)'/g)].map((one) => one[1]))]
}

const placeholdersOf = (text: string): string[] =>
  [...text.matchAll(/\{\{(\w+)\}\}/g)].map((one) => one[1]).sort()

// Why (ORCA-1686): the toast read Spanish around an English cause, and named no next step.
describe('Reopen team failure copy', () => {
  it('finds every key the copy renders', () => {
    expect(keysUsed()).toEqual(
      expect.arrayContaining([
        'reopenOnAccount',
        'reopenMissing',
        'reopenNotStarted',
        'reopenExitedSaid',
        'reopenExitedSilent'
      ])
    )
  })

  it.each(keysUsed())('translates %s into Spanish with the same placeholders', (key) => {
    expect(english[key], `${key} missing from en.json`).toBeTypeOf('string')
    expect(spanish[key], `${key} missing from es.json`).toBeTypeOf('string')
    expect(spanish[key]).not.toBe(english[key])
    expect(placeholdersOf(spanish[key])).toEqual(placeholdersOf(english[key]))
  })

  it.each([
    [{ kind: 'missing', account: null, said: null }, 'Start a fresh lead'],
    [{ kind: 'not-started', account: null, said: null }, 'Try Reopen team again'],
    [{ kind: 'exited', account: null, said: 'Invalid API key' }, '“Invalid API key”'],
    [{ kind: 'exited', account: null, said: null }, 'Open a new Claude tab']
  ] as const)('words %j with what to do next', (failure, next) => {
    const copy = teamLeadReopenFailureCopy(failure)

    expect(copy).toContain(next)
    expect(copy).not.toContain('printed nothing')
    expect(copy).not.toContain('{{')
  })
})

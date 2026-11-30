import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import en from './locales/en.json'
import es from './locales/es.json'

// ORCA-1510: the Send Feedback footer, button and toasts read English in es.
const PREFIX = 'auto.components.sidebar.SidebarFeedbackDialog.'
// Why: the same word in both languages.
const SAME_IN_BOTH = new Set(['c9e5ea0791'])
// Why: es copy says tú (neutral Spanish); these voseo forms must never appear.
const VOSEO =
  /\b(vos|podés|tenés|querés|sabés|intentá|probá|pegá|adjuntá|agregá|enviá|usá|continuá|abrí|escribí|compartí|esperá|conectá)\b/i

const english = en.auto.components.sidebar.SidebarFeedbackDialog as Record<string, string>
const spanish = es.auto.components.sidebar.SidebarFeedbackDialog as Record<string, string>

function keysUsedByDialog(): string[] {
  const source = readFileSync(
    join(__dirname, '..', 'components', 'sidebar', 'SidebarFeedbackDialog.tsx'),
    'utf8'
  )
  const used = [...source.matchAll(/'auto\.components\.sidebar\.SidebarFeedbackDialog\.(\w+)'/g)]
  return [...new Set(used.map((match) => match[1]))]
}

describe('Send Feedback dialog es copy', () => {
  it('finds the keys the dialog renders', () => {
    expect(keysUsedByDialog()).toEqual(
      expect.arrayContaining(['opensPublicIssue', 'continueOnGitHub', 'openingIssue'])
    )
  })

  it.each(keysUsedByDialog())('translates %s, which the dialog renders', (key) => {
    expect(english[key], `${PREFIX}${key} missing from en.json`).toBeTypeOf('string')
    expect(spanish[key], `${PREFIX}${key} missing from es.json`).toBeTypeOf('string')
    if (!SAME_IN_BOTH.has(key)) {
      expect(spanish[key], `${PREFIX}${key} is still English`).not.toBe(english[key])
    }
  })

  it('translates every key of the dialog in en.json', () => {
    const untranslated = Object.keys(english).filter(
      (key) => !SAME_IN_BOTH.has(key) && (!spanish[key] || spanish[key] === english[key])
    )
    expect(untranslated).toEqual([])
  })

  it('addresses the reader with tú, never voseo', () => {
    const voseo = Object.entries(spanish).filter(([, value]) => VOSEO.test(value))
    expect(voseo).toEqual([])
  })
})

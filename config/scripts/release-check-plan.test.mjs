import { describe, expect, it } from 'vitest'
import { partMentions, planParts, planStatus, plainText } from './release-check-plan.mjs'

const PLAN = [
  '# ORCA-7 plan: release check, 4 PRs under 400 non-test lines each',
  '',
  'Shape: one script. Squash subjects end `(ORCA-123) (#456)`.',
  '',
  'P1 (~300) What to test, from PR bodies',
  '- PR template: a new section (#12 is the template PR)',
  '**P2** · Multi-PR tickets',
  '- P3 -> ORCA-9 parity table',
  '## P4: release notes',
  'Order: P1 first, then P2 to P4.'
].join('\n')

describe('planParts', () => {
  it('reads the part lines of a text whose first line names a plan', () => {
    expect(planParts(PLAN)).toEqual([
      { id: 'P1', title: '(~300) What to test, from PR bodies' },
      { id: 'P2', title: 'Multi-PR tickets' },
      { id: 'P3', title: '-> ORCA-9 parity table' },
      { id: 'P4', title: 'release notes' }
    ])
  })

  it('ignores a text that is not a plan, or a plan of one part', () => {
    expect(planParts(PLAN.replace('plan:', 'audit:'))).toEqual([])
    expect(planParts('Split plan\nP1 everything in one PR')).toEqual([])
  })

  it('reads a plan written as Plane HTML', () => {
    const html =
      '<h1>Plan</h1><ul><li><p>P1 &amp; the store</p></li><li><p>P2 the CLI</p></li></ul>'
    expect(plainText(html)).toContain('P1 & the store\n')
    expect(planParts(html).map((part) => part.title)).toEqual(['& the store', 'the CLI'])
  })

  it('never leaves or decodes a tag', () => {
    expect(plainText('<scr<script>ipt>alert(1)</p>&lt;b&gt;')).toBe('ipt>alert(1)\n&lt;b&gt;')
  })

  it('reads a long run of markers in linear time', () => {
    const started = performance.now()
    expect(planParts(`plan\n${'#'.repeat(50000)}x\nP1 a\nP2 b`)).toHaveLength(2)
    expect(performance.now() - started).toBeLessThan(1000)
  })
})

describe('partMentions', () => {
  it('links a PR or ticket to the nearest part named before it in the same sentence', () => {
    const mentions = partMentions([
      'P1 merged in #1606 as cd353f6649 (on main). The ticket stays open for P2 to P5.',
      'P2 is https://github.com/acme/app/pull/1610, and P3 -> ORCA-9.',
      'Merged in #77: P4 is next. See #78 for the CI fix.'
    ])
    expect([...mentions.get('P1').prs]).toEqual([1606])
    expect([...mentions.get('P2').prs]).toEqual([1610])
    expect([...mentions.get('P3').tickets]).toEqual(['ORCA-9'])
    expect(mentions.has('P5')).toBe(false)
    expect(mentions.has('P4')).toBe(false)
  })

  it('ends a sentence after a closing quote or bracket too', () => {
    const mentions = partMentions([
      'Mark it as "P3 -> ORCA-<id>." Plans written as PR1 #456 are not read.'
    ])
    expect(mentions.has('P3')).toBe(false)
  })

  it('marks every part a dropped or superseded sentence names', () => {
    const mentions = partMentions(['P3 and P4 dropped by the lead, 2026-12-01.', 'P5: superseded'])
    expect(mentions.get('P3').dropped).toBe(true)
    expect(mentions.get('P4').dropped).toBe(true)
    expect(mentions.get('P5').dropped).toBe(true)
  })
})

describe('planStatus', () => {
  const status = (texts, mergedPrs = new Map([[1606, ['ORCA-7']]])) =>
    Object.fromEntries(
      planStatus({ self: 'ORCA-7', texts, mergedPrs }).map((part) => [part.id, part])
    )

  it('marks each part merged, ticketed, dropped or open', () => {
    const parts = status([
      'P1 merged in #1606. P2 is in review as #1700, see ORCA-7.',
      'P4 dropped: the workflow already has it.',
      PLAN
    ])
    expect(parts.P1).toMatchObject({ state: 'merged', prs: [1606] })
    expect(parts.P2).toMatchObject({ state: 'open', prs: [1700], tickets: [] })
    expect(parts.P3).toMatchObject({ state: 'ticketed', tickets: ['ORCA-9'] })
    expect(parts.P4.state).toBe('dropped')
  })

  it('counts a PR as merged only when its squash subject names the ticket', () => {
    const upstream = new Map([
      [1606, ['ORCA-7']],
      [1614, []],
      [456, ['ORCA-569']]
    ])
    const parts = status(['P1 merged in #1606. P2 is #1614. P3 is #456.', PLAN], upstream)
    expect(parts.P1.state).toBe('merged')
    expect(parts.P2).toMatchObject({ state: 'open', prs: [1614] })
    expect(parts.P3.state).toBe('ticketed')
  })

  it('reads the newest plan text first', () => {
    const revised = '## Revised plan\nP1 one\nP2 two\nP3 three'
    expect(Object.keys(status([revised, PLAN]))).toEqual(['P1', 'P2', 'P3'])
  })

  it('has no parts when no text is a plan', () => {
    expect(
      planStatus({ self: 'ORCA-7', texts: ['Merged P1 in #1606.'], mergedPrs: new Map() })
    ).toEqual([])
  })
})

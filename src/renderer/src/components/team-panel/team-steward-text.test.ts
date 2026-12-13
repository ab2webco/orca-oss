import { describe, expect, it, vi } from 'vitest'
import { teamStewardOf } from '../../../../shared/team-panel-steward'
import {
  teamStewardCacheText,
  teamStewardMomentText,
  teamStewardPlanText,
  teamStewardStampOf,
  teamStewardVisitText
} from './team-steward-text'

vi.mock('@/i18n/i18n', () => ({
  translate: (_key: string, fallback: string, options?: Record<string, unknown>) =>
    fallback.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(options?.[name] ?? ''))
}))

// ORCA-1242, ORCA-1692: who it is, the up or down sign with the pick it moved to, and why.
describe('teamStewardVisitText', () => {
  it('names itself, signs the pick it moved to up or down, and says why', () => {
    expect(
      teamStewardVisitText({ at: 1, lift: 'raise', to: 'Opus 5.5 · high', moment: 'edit' })
    ).toBe('Orca steward\n↑ Up to Opus 5.5 · high\nediting code')
    expect(
      teamStewardVisitText({ at: 2, lift: 'lower', to: 'Haiku 5.5 · low', moment: 'pr-ci' })
    ).toBe('Orca steward\n↓ Down to Haiku 5.5 · low\nwatching the PR and CI')
  })
})

// ORCA-1350: whether the member's prompt cache was warm, and why the steward kept or moved the model.
describe('teamStewardCacheText', () => {
  const cache = {
    at: 1,
    warm: true,
    known: true,
    ttl: '1h' as const,
    contextTokens: 120_400,
    why: 'warm-hold'
  }

  it('says warm or cold, the TTL, the context and why the model stayed or moved', () => {
    expect(teamStewardCacheText(cache, '09:20 PM')).toBe(
      '09:20 PM the cache was warm · 1 h · 120k tokens: kept the model, moved only effort'
    )
    expect(
      teamStewardCacheText({ ...cache, warm: false, ttl: '5m', why: 'cold' }, '09:20 PM')
    ).toBe(
      '09:20 PM the cache was cold · 5 min · 120k tokens: the cache was cold, so the model switched'
    )
    expect(teamStewardCacheText({ ...cache, why: 'pays-back' }, '09:20 PM')).toBe(
      '09:20 PM the cache was warm · 1 h · 120k tokens: the switch pays for its cache rewrite'
    )
  })

  it('says when it has not read the cache yet, which counts as warm', () => {
    expect(teamStewardCacheText({ ...cache, known: false, why: 'effort-only' }, '09:20 PM')).toBe(
      '09:20 PM the cache was not read yet, counted warm: only the effort changed'
    )
  })

  // ORCA-1363: a note on an unchanged pick, or a hold that kept the effort, read through the card's model.
  it('says nothing changed, or that a hold kept the model and the effort', () => {
    const opus = { model: 'claude-opus-5-5', effort: 'high' }
    const lineOf = (to: typeof opus, why: string) => {
      const row = teamStewardOf({
        session: 's1',
        ticket: 'ORCA-12',
        model: to.model,
        effort: to.effort,
        phase: 'pr-ci',
        plan: 'none',
        standDown: null,
        pinned: { model: false, effort: false },
        stepsSeen: 3,
        decisions: [
          {
            at: 1,
            moment: 'pr-ci',
            phase: 'pr-ci',
            from: opus,
            to,
            applied: false,
            source: 'default',
            why: 'watching the PR and CI',
            cache: { ...cache, extraUsd: null, breakEven: null, why }
          }
        ]
      }).steward?.cache
      return row ? teamStewardCacheText(row, '09:20 PM') : null
    }
    expect(lineOf(opus, 'effort-only')).toBe(
      '09:20 PM the cache was warm · 1 h · 120k tokens: nothing changed'
    )
    expect(lineOf(opus, 'warm-hold')).toBe(
      '09:20 PM the cache was warm · 1 h · 120k tokens: kept the model and the effort'
    )
    expect(lineOf({ ...opus, effort: 'low' }, 'warm-hold')).toBe(
      '09:20 PM the cache was warm · 1 h · 120k tokens: kept the model, moved only effort'
    )
  })

  // ORCA-1355: a switch that landed with a compaction, from this plugin or one before it.
  it('says a compaction switched the model, not that the cache was cold', () => {
    const cold = { ...cache, warm: false, why: 'compacted' }
    expect(teamStewardCacheText(cold, '09:20 PM')).toBe(
      '09:20 PM the cache was cold · 1 h · 120k tokens: a compaction rewrote the cache, so the model switched with it'
    )
    const opus = { model: 'claude-opus-5-5', effort: 'low' }
    const sonnet = { model: 'claude-sonnet-5-5', effort: 'low' }
    const row = teamStewardOf({
      session: 's1',
      ticket: 'ORCA-12',
      model: sonnet.model,
      effort: sonnet.effort,
      phase: 'pr-ci',
      plan: 'none',
      standDown: null,
      pinned: { model: false, effort: false },
      stepsSeen: 3,
      decisions: [
        {
          at: 1,
          moment: 'compacted',
          phase: 'pr-ci',
          from: opus,
          to: sonnet,
          applied: true,
          source: 'cache',
          why: 'a compaction rewrote the history: the held switch lands with it',
          cache: { ...cache, warm: false, extraUsd: null, breakEven: null, why: 'cold' }
        }
      ]
    }).steward?.cache
    expect(row?.why).toBe('compacted')
  })

  it('names the moments a held switch lands on', () => {
    expect(teamStewardMomentText('cold')).toBe('the cache went cold')
    expect(teamStewardMomentText('compacted')).toBe('a compaction rewrote the history')
  })

  it("names the lead pane's moments (ORCA-1606)", () => {
    expect(
      ['lead-watch', 'lead-review', 'lead-decide', 'person'].map(teamStewardMomentText)
    ).toEqual([
      'waiting on the members',
      "reading a member's report or diff",
      'launching, merging or answering',
      'you asked the lead'
    ])
  })
})

// ORCA-1355: the card's steward rows date a note that is not from today, in each language.
describe('teamStewardStampOf', () => {
  const now = new Date(2026, 10, 23, 10, 5).getTime()
  const today = new Date(2026, 10, 23, 9, 20).getTime()
  const yesterday = new Date(2026, 10, 22, 21, 20).getTime()
  // Why: newer ICU puts a narrow no-break space before AM/PM.
  const stamp = (at: number, locale: string) =>
    teamStewardStampOf(at, now, locale).replace(/\s/g, ' ')

  it('shows only the time for a note from today', () => {
    expect(stamp(today, 'en-US')).toBe('09:20 AM')
    expect(stamp(today, 'es-ES')).toBe('09:20')
  })

  it('adds the day for a note from another day', () => {
    expect(stamp(yesterday, 'en-US')).toBe('Nov 22, 09:20 PM')
    expect(stamp(yesterday, 'es-ES')).toBe('22 nov, 21:20')
  })
})

// ORCA-1603: the plan line says whose plan it is when the mod reports it.
describe('teamStewardPlanText', () => {
  const row = (extra: Record<string, unknown>) => ({ phase: 'map', steps: [], ...extra }) as never
  it("names the lead's plan or the default one, and keeps the old line without a source", () => {
    expect(teamStewardPlanText(row({ plan: 'following', planSource: 'lead' }))).toBe(
      "Following the lead's plan · map"
    )
    expect(teamStewardPlanText(row({ plan: 'deviated', planSource: 'default' }))).toBe(
      'Off the default plan · map'
    )
    expect(teamStewardPlanText(row({ plan: 'following' }))).toBe('Following the plan · map')
    expect(teamStewardPlanText(row({ plan: 'none', planSource: 'lead' }))).toBeNull()
  })
})

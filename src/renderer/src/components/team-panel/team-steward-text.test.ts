import { describe, expect, it, vi } from 'vitest'
import { teamStewardOf } from '../../../../shared/team-panel-steward'
import {
  teamStewardCacheText,
  teamStewardMomentText,
  teamStewardVisitText
} from './team-steward-text'

vi.mock('@/i18n/i18n', () => ({
  translate: (_key: string, fallback: string, options?: Record<string, unknown>) =>
    fallback.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(options?.[name] ?? ''))
}))

// ORCA-1242: what the steward says beside the member it visits in the scene.
describe('teamStewardVisitText', () => {
  it('says the pick it moved to, up or down, and why', () => {
    expect(
      teamStewardVisitText({ at: 1, lift: 'raise', to: 'Opus 5.5 · high', moment: 'edit' })
    ).toBe('Up to Opus 5.5 · high: editing code')
    expect(
      teamStewardVisitText({ at: 2, lift: 'lower', to: 'Haiku 5.5 · low', moment: 'pr-ci' })
    ).toBe('Down to Haiku 5.5 · low: watching the PR and CI')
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

  it('names the moments a held switch lands on', () => {
    expect(teamStewardMomentText('cold')).toBe('the cache went cold')
    expect(teamStewardMomentText('compacted')).toBe('a compaction rewrote the history')
  })
})

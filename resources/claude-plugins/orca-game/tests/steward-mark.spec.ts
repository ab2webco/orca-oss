import { describe, expect, it } from 'vitest'

import type { StewardDecision } from '../hooks/steward-record'
import { stewardMarkOf } from '../hooks/steward-mark'

const AT = Date.UTC(2026, 11, 11, 13, 20)
const decision = (patch: Partial<StewardDecision>): StewardDecision => ({
  at: AT,
  moment: 'edit',
  phase: 'implement',
  from: { model: 'claude-opus-5-5', effort: 'medium' },
  to: { model: 'claude-opus-5-5', effort: 'high' },
  applied: true,
  source: 'plan',
  why: 'edit',
  ...patch
})

// ORCA-1692: the band names the steward's last move for a few minutes, then says nothing.
describe('stewardMarkOf', () => {
  it('marks an effort raise as an arrow, the effort and the time in the game timezone', () => {
    expect(stewardMarkOf([decision({})], AT + 1000, 'America/Bogota')).toBe(
      '↑ high · steward 08:20'
    )
  })

  it('marks a model lowering with the family and effort', () => {
    const lowered = decision({ to: { model: 'claude-haiku-5-5', effort: 'low' } })
    expect(stewardMarkOf([lowered], AT, 'UTC')).toBe('↓ Haiku · low · steward 13:20')
  })

  it('says nothing after five minutes, for a move not applied, or one that changed nothing', () => {
    expect(stewardMarkOf([decision({})], AT + 5 * 60_000, 'UTC')).toBeNull()
    expect(stewardMarkOf([decision({ applied: false })], AT, 'UTC')).toBeNull()
    expect(
      stewardMarkOf([decision({ to: { model: 'claude-opus-5-5', effort: 'medium' } })], AT, 'UTC')
    ).toBeNull()
  })
})

import { describe, expect, it } from 'vitest'
import { gameReviewGateShownOf } from './orchestrator-game-review-gate-shown'

describe('gameReviewGateShownOf (ORCA-1519)', () => {
  it('shows each gate on an open or draft PR', () => {
    for (const gate of ['none', 'running', 'findings', 'clean'] as const) {
      expect(gameReviewGateShownOf({ state: 'open', gate })).toBe(gate)
    }
    expect(gameReviewGateShownOf({ state: 'draft', gate: 'running' })).toBe('running')
  })

  it('shows nothing once no review can hold the PR, or without a gate it knows', () => {
    expect(gameReviewGateShownOf({ state: 'merged', gate: 'findings' })).toBeNull()
    expect(gameReviewGateShownOf({ state: 'closed', gate: 'clean' })).toBeNull()
    expect(gameReviewGateShownOf({ state: 'open' })).toBeNull()
    expect(gameReviewGateShownOf({ state: 'open', gate: 'approved' })).toBeNull()
  })
})

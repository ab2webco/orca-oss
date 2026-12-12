import { describe, expect, it } from 'vitest'
import {
  TEAM_STEWARD_RECENT_MS,
  teamStewardCompactOf,
  teamStewardLastMoveOf,
  teamStewardRecentOf,
  teamStewardSignedOf
} from './team-steward-recent'

const raise = { at: 1000, lift: 'raise' as const, from: 'Opus 5.5 · medium', to: 'Opus 5.5 · high' }
const lower = { at: 1000, lift: 'lower' as const, from: 'Opus 5.5 · high', to: 'Haiku 5.5 · low' }

describe('the steward mark', () => {
  it('shows only the effort when the model stayed, and the pick when it moved', () => {
    expect(teamStewardCompactOf(raise)).toBe('↑ high')
    expect(teamStewardCompactOf(lower)).toBe('↓ Haiku 5.5 · low')
  })

  it('shows for five minutes after the move, then not', () => {
    expect(teamStewardRecentOf(raise, 1000 + TEAM_STEWARD_RECENT_MS - 1)).toBe('↑ high')
    expect(teamStewardRecentOf(raise, 1000 + TEAM_STEWARD_RECENT_MS)).toBeNull()
    expect(teamStewardRecentOf(raise, 999)).toBeNull()
    expect(teamStewardRecentOf(undefined, 1000)).toBeNull()
  })

  it('takes the last applied move that changed the pick', () => {
    const step = (at: number, lift: 'raise' | 'lower' | 'same', applied = true) => ({
      at,
      from: 'a',
      to: 'b',
      applied,
      lift
    })
    expect(
      teamStewardLastMoveOf([step(1, 'raise'), step(2, 'same'), step(3, 'lower', false)])?.at
    ).toBe(1)
    expect(teamStewardLastMoveOf([step(1, 'same')])).toBeUndefined()
  })

  it('signs the whole pick for a card that shows it in place of the model, only while recent', () => {
    expect(teamStewardSignedOf(lower, 2000)).toBe('↓ Haiku 5.5 · low')
    expect(teamStewardSignedOf(lower, 1000 + TEAM_STEWARD_RECENT_MS)).toBeNull()
    expect(teamStewardSignedOf(undefined, 2000)).toBeNull()
  })
})

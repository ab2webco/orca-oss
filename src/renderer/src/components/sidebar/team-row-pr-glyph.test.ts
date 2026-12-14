import { describe, expect, it } from 'vitest'
import { teamRowPrGlyph } from './team-row-pr-glyph'

describe('teamRowPrGlyph', () => {
  it('names one glyph per PR state a row must read at a glance', () => {
    expect(teamRowPrGlyph({ state: 'merged', ci: 'failure' })).toBe('merged')
    expect(teamRowPrGlyph({ state: 'open', ci: 'failure' })).toBe('failed')
    expect(teamRowPrGlyph({ state: 'open', ci: 'pending' })).toBe('running')
    expect(teamRowPrGlyph({ state: 'draft', ci: 'success' })).toBe('passed')
    expect(teamRowPrGlyph({ state: 'open', ci: 'none' })).toBeNull()
    expect(teamRowPrGlyph({ state: 'closed', ci: 'neutral' })).toBeNull()
  })
})

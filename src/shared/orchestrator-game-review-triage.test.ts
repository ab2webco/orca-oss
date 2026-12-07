import { describe, expect, it } from 'vitest'
import {
  gameTriageMissingOf,
  gameTriageSettles,
  parseGameReviewTriage,
  renderGameReviewTriageNote
} from './orchestrator-game-review-triage'

const COUNTS = { actOn: 1, consider: 1, noted: 0, dismissed: 0 }

describe('parseGameReviewTriage (ORCA-1600)', () => {
  it('reads each finding by its number, decision and reason', () => {
    expect(
      parseGameReviewTriage({
        headSha: 'a1b2c3d4e5f6',
        findings: [
          { id: 'f1', decision: 'reject', reason: '  the time zone is always UTC here ' },
          { id: 'F2', decision: 'defer', reason: 'ORCA-1700 tracks it' }
        ]
      })
    ).toEqual({
      headSha: 'a1b2c3d4e5f6',
      findings: [
        { id: 'F1', decision: 'reject', reason: 'the time zone is always UTC here' },
        { id: 'F2', decision: 'defer', reason: 'ORCA-1700 tracks it' }
      ]
    })
  })

  it('refuses a finding with no reason, an unknown decision, a bad number or a repeat', () => {
    const one = (finding: Record<string, unknown>) => () =>
      parseGameReviewTriage({ findings: [finding] })
    expect(one({ id: 'F1', decision: 'reject', reason: ' ' })).toThrow(
      'findings[0].reason must say why'
    )
    expect(one({ id: 'F1', decision: 'ignore', reason: 'x' })).toThrow(
      'findings[0].decision must be accept, reject, defer'
    )
    expect(one({ id: '1', decision: 'reject', reason: 'x' })).toThrow('like F1')
    expect(() =>
      parseGameReviewTriage({
        findings: [
          { id: 'F1', decision: 'reject', reason: 'x' },
          { id: 'f1', decision: 'defer', reason: 'y' }
        ]
      })
    ).toThrow('F1 is triaged twice')
    expect(() => parseGameReviewTriage({ findings: [] })).toThrow('needs a findings list')
  })
})

describe('gameTriageSettles', () => {
  const triage = (decisions: string[]) => ({
    at: '2026-12-06T00:00:00Z',
    findings: decisions.map((decision, index) => ({
      id: `F${index + 1}`,
      decision: decision as 'accept' | 'reject' | 'defer',
      reason: 'why'
    }))
  })

  it('settles only when every reported finding is decided and none is accepted', () => {
    expect(gameTriageSettles(triage(['reject', 'defer']), COUNTS)).toBe(true)
    expect(gameTriageSettles(triage(['reject', 'accept']), COUNTS)).toBe(false)
    expect(gameTriageSettles(triage(['reject']), COUNTS)).toBe(false)
    expect(gameTriageSettles(undefined, COUNTS)).toBe(false)
  })

  it('names the numbered findings a triage leaves out', () => {
    expect(gameTriageMissingOf(triage(['reject']).findings, COUNTS)).toEqual(['F2'])
  })
})

describe('renderGameReviewTriageNote', () => {
  it('binds the note to the head and gives each finding its own line', () => {
    expect(
      renderGameReviewTriageNote({
        number: 41,
        headSha: 'a1b2c3d4e5f6a7b8',
        findings: [
          { id: 'F1', decision: 'accept', reason: 'real bug' },
          { id: 'F2', decision: 'reject', reason: 'not reachable' }
        ]
      })
    ).toBe(
      [
        'Codex review triage of PR #41 at a1b2c3d4e5: 1 accept, 1 reject, 0 defer. It holds for a1b2c3d4e5 only; a later push needs a new review.',
        '',
        '- F1 accept: real bug',
        '- F2 reject: not reachable'
      ].join('\n')
    )
  })
})

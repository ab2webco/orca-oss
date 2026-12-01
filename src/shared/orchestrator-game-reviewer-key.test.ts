import { describe, expect, it } from 'vitest'
import {
  gameReviewerKeyOf,
  namesGameReviewerOf,
  reviewedTicketOf
} from './orchestrator-game-reviewer-key'
import { ticketOfMember } from './orchestrator-game-member-next'
import type { GameAgent } from './orchestrator-game-state'

const member = (overrides: Partial<GameAgent> = {}): GameAgent => ({
  paneKey: 'tab:author',
  displayName: 'Pip · CIN-12 Review gate for the cartelera',
  agentType: 'claude',
  state: 'idle',
  toolName: null,
  isLeader: false,
  isMember: true,
  worktree: { id: 'wt_author', branch: 'refs/heads/ana/cin-12', displayName: 'CIN-12' },
  ...overrides
})

const reviewer = (overrides: Partial<GameAgent> = {}): GameAgent =>
  member({
    paneKey: 'tab:reviewer',
    displayName: 'Bo · CIN-12 review',
    worktree: {
      id: 'wt_reviewer',
      branch: 'refs/heads/bo/cin-12-review',
      displayName: 'Bo · CIN-12 review'
    },
    ...overrides
  })

describe('reviewer key (ORCA-1516)', () => {
  it('round-trips a ticket and leaves other keys alone', () => {
    expect(gameReviewerKeyOf('cin-12')).toBe('CIN-12-REVIEW')
    expect(reviewedTicketOf('CIN-12-REVIEW')).toBe('CIN-12')
    expect(reviewedTicketOf('CIN-12')).toBeNull()
    expect(reviewedTicketOf('-REVIEW')).toBeNull()
  })

  it('names a reviewer only by its key, never by a title that starts with Review', () => {
    expect(namesGameReviewerOf('bo/cin-12-review', 'CIN-12')).toBe(true)
    expect(namesGameReviewerOf('Pip · CIN-12 Review gate', 'CIN-12')).toBe(false)
    expect(namesGameReviewerOf('bo/cin-12-reviewer', 'CIN-12')).toBe(false)
    expect(namesGameReviewerOf('bo/xcin-12-review', 'CIN-12')).toBe(false)
  })
})

describe('ticketOfMember with a reviewer beside its author', () => {
  it('keeps the ticket for the author and gives the reviewer its own key', () => {
    expect(ticketOfMember(member())).toBe('CIN-12')
    expect(ticketOfMember(reviewer())).toBe('CIN-12-REVIEW')
  })

  it('gives the reviewer its key even when its worktree carries the linked ticket', () => {
    const linked = reviewer({
      workItem: { provider: 'jira', identifier: 'CIN-12' } as GameAgent['workItem']
    })
    expect(ticketOfMember(linked)).toBe('CIN-12-REVIEW')
  })
})

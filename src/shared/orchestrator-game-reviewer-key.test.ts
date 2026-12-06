import { describe, expect, it } from 'vitest'
import {
  gameReviewerKeyOf,
  namesGameReviewerOf,
  reviewedTicketOf
} from './orchestrator-game-reviewer-key'
import { idleNextOf, phaseNextOf, ticketOfMember } from './orchestrator-game-member-next'
import type { GameAgent, GameReview } from './orchestrator-game-state'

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

const pr = (overrides: Partial<GameReview> = {}): GameReview => ({
  provider: 'github',
  number: 41,
  title: 'feat: cartelera (CIN-12)',
  url: 'https://github.com/o/r/pull/41',
  state: 'open',
  ci: 'success',
  headSha: 'a1b2c3d4e5f6',
  ...overrides
})

describe('reviewer key (ORCA-1516)', () => {
  it('round-trips a ticket and leaves other keys alone', () => {
    expect(gameReviewerKeyOf('cin-12')).toBe('CIN-12-REVIEW')
    expect(reviewedTicketOf('CIN-12-REVIEW')).toBe('CIN-12')
    expect(reviewedTicketOf('CIN-12')).toBeNull()
    expect(reviewedTicketOf('-REVIEW')).toBeNull()
  })

  it('round-trips the Codex reviewer key, its own beside the default one (ORCA-1600)', () => {
    expect(gameReviewerKeyOf('cin-12', 'codex')).toBe('CIN-12-CODEX')
    expect(reviewedTicketOf('CIN-12-CODEX')).toBe('CIN-12')
    expect(reviewedTicketOf('-CODEX')).toBeNull()
    expect(namesGameReviewerOf('bo/cin-12-codex', 'CIN-12')).toBe(true)
    expect(namesGameReviewerOf('bo/cin-12-codexer', 'CIN-12')).toBe(false)
  })

  it('names a reviewer only by its key, never by a title that starts with Review', () => {
    expect(namesGameReviewerOf('bo/cin-12-review', 'CIN-12')).toBe(true)
    expect(namesGameReviewerOf('Pip · CIN-12 Review gate', 'CIN-12')).toBe(false)
    expect(namesGameReviewerOf('bo/cin-12-reviewer', 'CIN-12')).toBe(false)
    expect(namesGameReviewerOf('bo/xcin-12-review', 'CIN-12')).toBe(false)
    expect(namesGameReviewerOf('bo/cin-12-review-autostart', 'CIN-12')).toBe(false)
    expect(namesGameReviewerOf('cin-12-review', 'CIN-12')).toBe(true)
  })
})

describe('ticketOfMember with a reviewer beside its author', () => {
  it('keeps the ticket for the author and gives the reviewer its own key', () => {
    expect(ticketOfMember(member())).toBe('CIN-12')
    expect(ticketOfMember(reviewer())).toBe('CIN-12-REVIEW')
  })

  it('gives the Codex reviewer its own key, apart from the default reviewer (ORCA-1600)', () => {
    const codex = reviewer({
      displayName: 'Bo · CIN-12 Codex review',
      worktree: {
        id: 'wt_codex',
        branch: 'refs/heads/bo/cin-12-codex',
        displayName: 'Bo · CIN-12 Codex review'
      }
    })
    expect(ticketOfMember(codex)).toBe('CIN-12-CODEX')
    expect(phaseNextOf(codex, 'idle')).toBe(
      'read its review in your inbox, then game stop CIN-12-CODEX'
    )
  })

  it('gives the reviewer its key even when its worktree carries the linked ticket', () => {
    const linked = reviewer({
      workItem: { provider: 'jira', identifier: 'CIN-12' } as GameAgent['workItem']
    })
    expect(ticketOfMember(linked)).toBe('CIN-12-REVIEW')
  })

  it('keeps the ticket for an author whose branch only starts with the reviewer key', () => {
    const author = member({
      displayName: 'Pip · ORCA-1520 autoReview',
      worktree: {
        id: 'wt_author',
        branch: 'refs/heads/fabolivark/orca-1520-review-autostart',
        displayName: 'orca-1520-review-autostart'
      }
    })
    expect(ticketOfMember(author)).toBe('ORCA-1520')
  })
})

describe('the next step around a review', () => {
  it('offers game review on a green PR with no reviewer, and waits while one runs', () => {
    expect(idleNextOf(pr({ gate: 'none' }))).toBe('game review 41')
    expect(idleNextOf(pr({ gate: 'running' }))).toBe('wait for its reviewer')
    expect(idleNextOf(pr({ gate: 'clean' }))).toBe('review PR #41')
  })

  it("leaves a member's own state, which has no gate, as it was", () => {
    expect(idleNextOf(pr())).toBe('review PR #41')
    expect(idleNextOf(pr({ gate: 'none', ci: 'pending' }))).toBe('wait for CI')
  })

  it('never asks an idle reviewer to push', () => {
    expect(phaseNextOf(reviewer(), 'idle')).toBe(
      'read its review in your inbox, then game stop CIN-12-REVIEW'
    )
    expect(phaseNextOf(member(), 'idle')).toBe('push')
  })
})

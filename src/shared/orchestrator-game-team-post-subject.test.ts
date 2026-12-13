import { describe, expect, it } from 'vitest'
import type { GameTeamPost } from './orchestrator-game-team-thread'
import { gameTeamPostSubjectOf } from './orchestrator-game-team-post-subject'

const post = (subject: string, body = 'Ready for review.'): GameTeamPost => ({
  id: 'msg_1',
  at: '2026-12-12T10:00:00Z',
  author: { kind: 'member', ticket: 'ORCA-12' },
  ticket: 'ORCA-12',
  kind: 'ready',
  subject,
  body,
  waiting: false,
  replyTo: null,
  failure: null,
  prs: []
})

describe('gameTeamPostSubjectOf', () => {
  it("shows a member's title without the ticket the post already names", () => {
    expect(gameTeamPostSubjectOf(post('orca-12: PR #41 ready'), false)).toBe('PR #41 ready')
  })

  it("drops a title that repeats the body, only names the kind, or is a reply's Re: line", () => {
    expect(gameTeamPostSubjectOf(post('Ready for review.'), false)).toBeNull()
    expect(gameTeamPostSubjectOf(post('Merge ready'), false)).toBeNull()
    expect(gameTeamPostSubjectOf(post('  '), false)).toBeNull()
    expect(gameTeamPostSubjectOf(post('Re: Which port?'), true)).toBeNull()
    expect(gameTeamPostSubjectOf(post('Re: Which port?'), false)).toBe('Re: Which port?')
  })
})

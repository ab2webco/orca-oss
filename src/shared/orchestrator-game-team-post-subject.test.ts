import { describe, expect, it } from 'vitest'
import type { GameTeamPost } from './orchestrator-game-team-thread'
import { gameTeamOwnerQuoteOf, gameTeamPostSubjectOf } from './orchestrator-game-team-post-subject'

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

  it("drops the internal prefix of a reply to the person's Team thread post, answered post in the thread or not (ORCA-1742)", () => {
    expect(
      gameTeamPostSubjectOf(
        post('Re: Owner in the Team thread: Pause the arcade', 'Paused.'),
        false
      )
    ).toBeNull()
    expect(
      gameTeamPostSubjectOf(post('Re: Owner in the Team thread on ORCA-12: Pause it', 'Ok.'), true)
    ).toBeNull()
  })
})

describe('gameTeamOwnerQuoteOf', () => {
  const owner = (body: string): GameTeamPost => ({
    ...post('', body),
    author: { kind: 'owner' },
    kind: 'note'
  })

  it("quotes the person's words from the post it answers, or from the reply's subject when that post is gone", () => {
    expect(gameTeamOwnerQuoteOf(post('Re: anything', 'Paused.'), owner('Pause the arcade'))).toBe(
      'Pause the arcade'
    )
    expect(
      gameTeamOwnerQuoteOf(post('Re: Owner in the Team thread: Pause the arcade', 'Ok.'), undefined)
    ).toBe('Pause the arcade')
    expect(
      gameTeamOwnerQuoteOf(
        post('Re: Re: Owner in the Team thread on ORCA-12: Ship it today', 'Ok.'),
        undefined
      )
    ).toBe('Ship it today')
  })

  it('quotes nothing for a reply to a member or a post that answers nobody', () => {
    expect(gameTeamOwnerQuoteOf(post('Re: Which port?'), post('Which port?'))).toBeNull()
    expect(gameTeamOwnerQuoteOf(post('PR #41 ready'), undefined)).toBeNull()
  })
})

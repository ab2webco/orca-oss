import { describe, expect, it } from 'vitest'
import type { GameTeamPost } from './orchestrator-game-team-thread'
import { gameTeamThreadRowsOf } from './orchestrator-game-team-thread-rows'

const post = (id: string, overrides: Partial<GameTeamPost> = {}): GameTeamPost => ({
  id,
  at: '2026-12-15T10:00:00Z',
  author: { kind: 'lead' },
  ticket: null,
  kind: 'note',
  subject: '',
  body: id,
  waiting: false,
  replyTo: null,
  failure: null,
  prs: [],
  ...overrides
})

describe('gameTeamThreadRowsOf (ORCA-1754)', () => {
  it('puts replies under the post they answer, the conversation with new activity last', () => {
    const rows = gameTeamThreadRowsOf([
      post('o1', { author: { kind: 'owner' } }),
      post('m1', { author: { kind: 'member', ticket: 'ORCA-1' } }),
      post('r1', { replyTo: 'o1' }),
      post('r2', { replyTo: 'r1' })
    ])
    expect(rows.map((row) => [row.post.id, row.reply])).toEqual([
      ['m1', false],
      ['o1', false],
      ['r1', true],
      ['r2', true]
    ])
    expect(rows.find((row) => row.post.id === 'r2')?.answered?.id).toBe('r1')
  })

  // Why: the lead answered the same request twice and each answer repeated the quote.
  it("shows the person's quoted words once, and never under their own post", () => {
    const subject = 'Re: Owner in the Team thread: Daily, please'
    const rows = gameTeamThreadRowsOf([
      post('a', { subject }),
      post('b', { subject }),
      post('o1', { author: { kind: 'owner' }, body: 'Pause' }),
      post('c', { subject: 'Re: Owner in the Team thread: Pause', replyTo: 'o1' })
    ])
    expect(rows.map((row) => row.quote)).toEqual(['Daily, please', null, null, null])
  })

  it('survives a reply loop from another build', () => {
    const rows = gameTeamThreadRowsOf([post('x', { replyTo: 'y' }), post('y', { replyTo: 'x' })])
    expect(rows).toHaveLength(2)
  })
})

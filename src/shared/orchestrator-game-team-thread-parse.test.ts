import { describe, expect, it } from 'vitest'
import type { GameTeamPost } from './orchestrator-game-team-thread'
import { parseGameTeamThread } from './orchestrator-game-team-thread-parse'

const post = (overrides: Partial<GameTeamPost> = {}): GameTeamPost => ({
  id: 'msg_1',
  at: '2026-12-11 10:00:01',
  author: { kind: 'member', ticket: 'ORCA-1' },
  ticket: 'ORCA-1',
  kind: 'ready',
  subject: 'PR #7 ready',
  body: 'Ready for review',
  waiting: false,
  replyTo: null,
  failure: null,
  prs: ['https://github.com/o/r/pull/7'],
  ...overrides
})

describe('parseGameTeamThread', () => {
  it("reads the host's Team thread as sent", () => {
    const sent = [post(), post({ id: 'msg_2', author: { kind: 'owner' }, kind: 'note', prs: [] })]

    expect(parseGameTeamThread({ threads: [], team: { posts: sent } })).toEqual({
      posts: sent,
      fromThreads: false
    })
  })

  it("keeps a newer host's unknown kind as a note and drops only the post it cannot read", () => {
    const parsed = parseGameTeamThread({
      team: { posts: [post({ kind: 'celebration' as never }), { id: 'broken' }] }
    })

    expect(parsed.posts.map((one) => [one.id, one.kind])).toEqual([['msg_1', 'note']])
  })

  it("reads a memory chip's lesson, and keeps the chip when only its lesson is odd", () => {
    const parsed = parseGameTeamThread({
      team: {
        posts: [
          post({ kind: 'memory', lesson: { kind: 'failure', count: 2 } }),
          post({ id: 'msg_2', kind: 'memory', lesson: { kind: 'odd', count: 0 } as never })
        ]
      }
    })

    expect(parsed.posts.map((one) => [one.id, one.kind, one.lesson])).toEqual([
      ['msg_1', 'memory', { kind: 'failure', count: 2 }],
      ['msg_2', 'memory', undefined]
    ])
  })

  it("reads a lead relay's recipients, and drops only an odd list", () => {
    const parsed = parseGameTeamThread({
      team: {
        posts: [
          post({ id: 'r1', author: { kind: 'lead' }, kind: 'note', relayTo: ['ORCA-1', 'ORCA-2'] }),
          post({ id: 'r2', author: { kind: 'lead' }, kind: 'note', relayTo: 'ORCA-1' as never })
        ]
      }
    })

    expect(parsed.posts.map((one) => [one.id, one.relayTo])).toEqual([
      ['r1', ['ORCA-1', 'ORCA-2']],
      ['r2', undefined]
    ])
  })

  it('merges the per-ticket threads when an older host sends no Team thread', () => {
    const parsed = parseGameTeamThread({
      threads: [
        {
          ticket: 'ORCA-1',
          last: '2026-12-11 10:00:02',
          waiting: 0,
          messages: [
            {
              id: 'msg_1',
              at: '2026-12-11 10:00:02',
              from: 'ORCA-1',
              to: 'lead',
              kind: 'merge_ready',
              subject: 'PR #7 ready',
              body: 'Ready',
              failure: null
            }
          ]
        }
      ],
      waiting: [],
      answered: []
    })

    expect(parsed.fromThreads).toBe(true)
    expect(parsed.posts.map((one) => [one.id, one.author, one.kind])).toEqual([
      ['msg_1', { kind: 'member', ticket: 'ORCA-1' }, 'ready']
    ])
  })
})

describe('parseGameTeamThread from an older host (ORCA-1754)', () => {
  it("unflags a member's acknowledgement the host still sends as a waiting escalation", () => {
    const ack = post({ kind: 'blocked', subject: 'Re: Daily', body: 'no, thanks', waiting: true })
    const ask = post({ id: 'msg_2', kind: 'blocked', body: 'Which port?', waiting: true })

    const { posts } = parseGameTeamThread({ team: { posts: [ack, ask] } })

    expect(posts.map((one) => [one.id, one.kind, one.waiting])).toEqual([
      ['msg_1', 'note', false],
      ['msg_2', 'blocked', true]
    ])
  })

  it("reads a newer host's options and @mention targets, and drops malformed ones", () => {
    const { posts } = parseGameTeamThread({
      team: {
        posts: [
          post({ options: ['a', 'b'], to: ['ORCA-2'] }),
          { ...post({ id: 'msg_2' }), options: 'a', to: [] }
        ]
      }
    })

    expect(posts.map((one) => [one.options, one.to])).toEqual([
      [['a', 'b'], ['ORCA-2']],
      [undefined, undefined]
    ])
  })
})

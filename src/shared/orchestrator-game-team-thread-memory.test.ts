import { describe, expect, it } from 'vitest'
import type { GameLesson } from './orchestrator-game-lessons'
import {
  GAME_TEAM_POSTS_MAX,
  type GameTeamPost,
  type GameTeamThread
} from './orchestrator-game-team-thread'
import { gameTeamThreadWithLessons } from './orchestrator-game-team-thread-memory'

const post = (id: string, at: string, ticket: string | null): GameTeamPost => ({
  id,
  at,
  author: ticket ? { kind: 'member', ticket } : { kind: 'lead' },
  ticket,
  kind: 'note',
  subject: '',
  body: id,
  waiting: false,
  replyTo: null,
  failure: null,
  prs: []
})

const lesson = (overrides: Partial<GameLesson>): GameLesson => ({
  fingerprint: 'achievement:merged pr',
  kind: 'achievement',
  project: 'orca',
  ticket: 'ORCA-12',
  character: 'Sabio',
  what: 'Merged: PR #41 merged',
  evidence: '#41',
  count: 1,
  firstSeen: '2026-12-12T10:05:00Z',
  lastSeen: '2026-12-12T10:05:00Z',
  superseded: false,
  ...overrides
})

const thread: GameTeamThread = {
  posts: [
    post('started', '2026-12-12T10:00:00Z', null),
    post('ready', '2026-12-12T10:04:00Z', 'ORCA-12'),
    post('later', '2026-12-12T10:09:00Z', null)
  ]
}

const ids = (read: GameTeamThread): string[] => read.posts.map((one) => one.id)

describe('gameTeamThreadWithLessons', () => {
  it("puts a kept lesson on its member's line at the time Orca kept it", () => {
    const read = gameTeamThreadWithLessons(thread, [lesson({ ticket: 'orca-12', count: 3 })])

    expect(ids(read)).toEqual(['started', 'ready', 'lesson:achievement:merged pr', 'later'])
    expect(read.posts[2]).toMatchObject({
      author: { kind: 'member', ticket: 'ORCA-12' },
      ticket: 'ORCA-12',
      kind: 'memory',
      body: 'Merged: PR #41 merged',
      lesson: { kind: 'achievement', count: 3 }
    })
  })

  it('leaves out lessons older than the thread, set aside, without a ticket or from a member not in it', () => {
    const read = gameTeamThreadWithLessons(thread, [
      lesson({ fingerprint: 'old', lastSeen: '2026-12-11T09:00:00Z' }),
      lesson({ fingerprint: 'superseded', superseded: true }),
      lesson({ fingerprint: 'ticketless', ticket: null }),
      lesson({ fingerprint: 'elsewhere', ticket: 'ORCA-99' })
    ])

    expect(ids(read)).toEqual(['started', 'ready', 'later'])
  })

  it('adds no chip to an empty thread, and keeps the newest posts when chips fill it', () => {
    expect(gameTeamThreadWithLessons({ posts: [] }, [lesson({})])).toEqual({ posts: [] })

    const full: GameTeamThread = {
      posts: Array.from({ length: GAME_TEAM_POSTS_MAX }, (_, at) =>
        post(`p${at}`, `2026-12-12T10:00:${String(at % 60).padStart(2, '0')}Z`, 'ORCA-12')
      )
    }
    const read = gameTeamThreadWithLessons(full, [lesson({ lastSeen: '2026-12-12T11:00:00Z' })])

    expect(read.posts).toHaveLength(GAME_TEAM_POSTS_MAX)
    expect(read.posts.at(-1)?.kind).toBe('memory')
  })
})

import { describe, expect, it } from 'vitest'
import type { OrcaRuntimeService } from '../../orca-runtime'
import type { GameLesson } from '../../../../shared/orchestrator-game-lessons'
import type { GameTeamPost } from '../../../../shared/orchestrator-game-team-thread'
import { RpcDispatcher } from '../dispatcher'
import { ORCHESTRATOR_GAME_INBOX_THREADS_METHODS } from './orchestrator-game-inbox-threads'

const ready: GameTeamPost = {
  id: 'msg_1',
  at: '2026-12-12T10:00:00Z',
  author: { kind: 'member', ticket: 'ORCA-12' },
  ticket: 'ORCA-12',
  kind: 'ready',
  subject: '',
  body: 'PR #41 is ready',
  waiting: false,
  replyTo: null,
  failure: null,
  prs: []
}

const kept: GameLesson = {
  fingerprint: 'achievement:merged',
  kind: 'achievement',
  project: 'orca',
  ticket: 'ORCA-12',
  character: 'Sabio',
  what: 'Merged: PR #41 merged',
  evidence: null,
  count: 1,
  firstSeen: '2026-12-12T10:05:00Z',
  lastSeen: '2026-12-12T10:05:00Z',
  superseded: false
}

function dispatcherWith(lessons: () => Promise<GameLesson[]>) {
  const calls: [string, unknown][] = []
  const runtime = {
    getRuntimeId: () => 'runtime',
    getGameBoard: () => ({
      inboxThreads: async (args: { team?: boolean }) => {
        calls.push(['inboxThreads', args])
        return {
          threads: [],
          waiting: [],
          answered: [],
          ...(args.team ? { team: { posts: [ready] } } : {})
        }
      }
    }),
    listGameLessonsKept: async (args: unknown) => {
      calls.push(['listGameLessonsKept', args])
      return lessons()
    }
  } as unknown as OrcaRuntimeService
  const dispatcher = new RpcDispatcher({
    runtime,
    methods: ORCHESTRATOR_GAME_INBOX_THREADS_METHODS
  })
  const send = async (params: unknown) => {
    const response = await dispatcher.dispatch({
      id: 'b',
      authToken: 'test',
      method: 'game.inboxThreads',
      params
    })
    expect(response.ok).toBe(true)
    return (response as { result: { team?: { posts: GameTeamPost[] } } }).result
  }
  return { send, calls }
}

describe('game.inboxThreads (ORCA-878, ORCA-1702)', () => {
  it("reads the caller's project threads, and the Team thread only when asked", async () => {
    const { send, calls } = dispatcherWith(async () => [kept])

    expect(await send({ worktreeId: 'wt_1' })).toEqual({ threads: [], waiting: [], answered: [] })
    expect((await send({ worktreeId: 'wt_1', team: true })).team?.posts).toEqual([ready])
    expect(calls).toEqual([
      ['inboxThreads', { worktreeId: 'wt_1', terminalHandle: undefined, team: undefined }],
      ['inboxThreads', { worktreeId: 'wt_1', terminalHandle: undefined, team: true }]
    ])
  })

  it('adds the memory chips only for a caller that asks, since an older build would draw them as notes', async () => {
    const { send, calls } = dispatcherWith(async () => [kept])

    const read = await send({ worktreeId: 'wt_1', team: true, memory: true })

    expect(read.team?.posts.map((post) => post.kind)).toEqual(['ready', 'memory'])
    expect(calls.at(-1)).toEqual([
      'listGameLessonsKept',
      { worktreeId: 'wt_1', terminalHandle: undefined }
    ])
  })

  it('still sends the thread when the lessons cannot be read', async () => {
    const { send } = dispatcherWith(async () => {
      throw new Error('EACCES')
    })

    expect((await send({ worktreeId: 'wt_1', team: true, memory: true })).team?.posts).toEqual([
      ready
    ])
  })
})

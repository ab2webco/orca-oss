import { beforeAll, describe, expect, it } from 'vitest'
import { materializeReleaseCheckout, resolveBaselineReleaseRef } from './release-checkout'
import { RpcDispatcher } from '../../../src/main/runtime/rpc/dispatcher'
import { ORCHESTRATOR_GAME_BOARD_METHODS } from '../../../src/main/runtime/rpc/methods/orchestrator-game-board'
import { gameInboxThreadsReadOf } from '../../../src/shared/orchestrator-game-team-thread'
import { parseGameTeamThread } from '../../../src/shared/orchestrator-game-team-thread-parse'
import type { GameInboxSource } from '../../../src/shared/orchestrator-game-inbox'

// Why: a cold CI run extracts the baseline checkout before the first pairing.
const SUITE_TIMEOUT_MS = 180_000

type Dispatcher = new (options: { runtime: unknown; methods: unknown[] }) => {
  dispatch: (request: {
    id: string
    authToken: string
    method: string
    params?: unknown
  }) => Promise<{ ok: boolean; result?: unknown }>
}

type Build = {
  RpcDispatcher: Dispatcher
  methods: unknown[]
  /** What the build's host board answers for game.inboxThreads, given the args its handler passed. */
  board: (args: Record<string, unknown>) => unknown
  parseGameInboxThreads: (raw: unknown) => unknown
}

const SOURCE: GameInboxSource = {
  leadAddresses: ['term_lead', 'run:run_1'],
  members: [{ ticket: 'ORCA-1', addresses: ['term_1', 'dispatch:d1'] }],
  mail: [
    {
      id: 'msg_1',
      from_handle: 'term_lead',
      to_handle: 'dispatch:d1',
      subject: 'ORCA-1 brief',
      body: 'the whole brief',
      type: 'dispatch',
      read: 1,
      sequence: 1,
      created_at: '2026-12-11 10:00:01',
      payload: null
    },
    {
      id: 'msg_2',
      from_handle: 'dispatch:d1',
      to_handle: 'run:run_1',
      subject: 'PR #7 ready',
      body: 'Ready for review',
      type: 'merge_ready',
      read: 0,
      sequence: 2,
      created_at: '2026-12-11 10:00:02',
      payload: null
    }
  ]
}

let current: Build
let baseline: Build
const boardCalls: Record<string, unknown>[] = []

function importFromCheckout(specifier: string): Promise<Record<string, unknown>> {
  return import(/* @vite-ignore */ specifier) as Promise<Record<string, unknown>>
}

beforeAll(async () => {
  const checkout = materializeReleaseCheckout(resolveBaselineReleaseRef())
  const base = `${checkout.root}/src`
  const [dispatcher, methods, threads, parse, currentParse] = await Promise.all([
    importFromCheckout(`${base}/main/runtime/rpc/dispatcher.ts`),
    importFromCheckout(`${base}/main/runtime/rpc/methods/orchestrator-game-board.ts`),
    importFromCheckout(`${base}/shared/orchestrator-game-inbox-threads.ts`),
    importFromCheckout(`${base}/shared/orchestrator-game-inbox-threads-parse.ts`),
    import('../../../src/shared/orchestrator-game-inbox-threads-parse')
  ])
  const oldThreadsOf = threads.gameInboxThreadsOf as (source: unknown) => unknown
  baseline = {
    RpcDispatcher: dispatcher.RpcDispatcher as Dispatcher,
    methods: methods.ORCHESTRATOR_GAME_BOARD_METHODS as unknown[],
    board: () => oldThreadsOf(SOURCE),
    parseGameInboxThreads: parse.parseGameInboxThreads as Build['parseGameInboxThreads']
  }
  current = {
    RpcDispatcher: RpcDispatcher as unknown as Dispatcher,
    methods: ORCHESTRATOR_GAME_BOARD_METHODS,
    board: (args) => gameInboxThreadsReadOf(SOURCE, args.team === true),
    parseGameInboxThreads: currentParse.parseGameInboxThreads
  }
}, SUITE_TIMEOUT_MS)

async function inboxThreadsFrom(host: Build, params: Record<string, unknown>): Promise<unknown> {
  const runtime = {
    getRuntimeId: () => 'runtime',
    getGameBoard: () => ({
      inboxThreads: async (args: Record<string, unknown>) => {
        boardCalls.push(args)
        return host.board(args)
      }
    })
  }
  const dispatcher = new host.RpcDispatcher({ runtime, methods: host.methods })
  const response = await dispatcher.dispatch({
    id: 'team-thread',
    authToken: 'test',
    method: 'game.inboxThreads',
    params
  })
  expect(response.ok).toBe(true)
  return response.result
}

describe('game.inboxThreads Team thread across builds (ORCA-1702)', () => {
  it("new client, old host: the host drops `team`, and the client merges the old host's threads", async () => {
    boardCalls.length = 0
    const result = await inboxThreadsFrom(baseline, { worktreeId: 'wt', team: true })

    expect(boardCalls[0]).not.toHaveProperty('team')
    expect(result).not.toHaveProperty('team')
    const thread = parseGameTeamThread(result)
    expect(thread.fromThreads).toBe(true)
    expect(thread.posts.map((post) => [post.id, post.author, post.kind, post.body])).toEqual([
      ['msg_1', { kind: 'lead' }, 'started', ''],
      ['msg_2', { kind: 'member', ticket: 'ORCA-1' }, 'ready', 'Ready for review']
    ])
  })

  it('old client, new host: a read without `team` is unchanged, and an extra `team` never changes what the old parser reads', async () => {
    const plain = await inboxThreadsFrom(current, { worktreeId: 'wt' })
    const withTeam = await inboxThreadsFrom(current, { worktreeId: 'wt', team: true })

    expect(plain).not.toHaveProperty('team')
    expect(baseline.parseGameInboxThreads(plain)).toEqual(baseline.board({}))
    expect(baseline.parseGameInboxThreads(withTeam)).toEqual(baseline.parseGameInboxThreads(plain))
  })

  it('new client, new host: the host sends its Team thread and the client reads it as sent', async () => {
    const result = await inboxThreadsFrom(current, { worktreeId: 'wt', team: true })

    const thread = parseGameTeamThread(result)
    expect(thread.fromThreads).toBe(false)
    expect(thread.posts.map((post) => [post.id, post.kind])).toEqual([
      ['msg_1', 'started'],
      ['msg_2', 'ready']
    ])
  })
})

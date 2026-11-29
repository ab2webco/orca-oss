import { describe, expect, it } from 'vitest'
import type { OrcaRuntimeService } from '../../orca-runtime'
import { RpcDispatcher } from '../dispatcher'
import { ORCHESTRATOR_GAME_BOARD_METHODS } from './orchestrator-game-board'

function dispatcherWith(board: Record<string, (args: unknown) => Promise<unknown>>) {
  const calls: [string, unknown][] = []
  let fleetChanges = 0
  let wakes = 0
  const gameBoard = Object.fromEntries(
    Object.entries(board).map(([name, fn]) => [
      name,
      async (args: unknown) => {
        calls.push([name, args])
        return fn(args)
      }
    ])
  )
  const runtime = {
    getRuntimeId: () => 'runtime',
    getGameBoard: () => gameBoard,
    noteGameFleetChanged: () => {
      fleetChanges += 1
    },
    getWorkerSetupAdmission: () => ({
      wake: () => {
        wakes += 1
      }
    })
  } as unknown as OrcaRuntimeService
  const dispatcher = new RpcDispatcher({ runtime, methods: ORCHESTRATOR_GAME_BOARD_METHODS })
  const send = (method: string, params: unknown) =>
    dispatcher.dispatch({ id: 'b', authToken: 'test', method, params })
  return { send, calls, fleetChanges: () => fleetChanges, wakes: () => wakes }
}

describe('game board RPC', () => {
  it("posts an event of a known kind for the caller's project", async () => {
    const { send, calls } = dispatcherWith({ postEvent: async () => ({ posted: true }) })

    await expect(
      send('game.eventPost', {
        terminalHandle: 'h1',
        kind: 'pr_opened',
        ticket: 'CIN-1',
        text: 'PR #41'
      })
    ).resolves.toMatchObject({ ok: true, result: { posted: true } })
    await expect(send('game.eventPost', { kind: 'exploded' })).resolves.toMatchObject({
      ok: false
    })
    await expect(
      send('game.eventPost', { kind: 'failed', text: 'x'.repeat(700) })
    ).resolves.toMatchObject({ ok: false })
    expect(calls).toEqual([
      [
        'postEvent',
        {
          worktreeId: undefined,
          terminalHandle: 'h1',
          kind: 'pr_opened',
          ticket: 'CIN-1',
          text: 'PR #41',
          key: undefined
        }
      ]
    ])
  })

  it("lists the caller project's events with its filters", async () => {
    const { send, calls } = dispatcherWith({ events: async () => ({ events: [] }) })

    await expect(
      send('game.events', { worktreeId: 'wt1', ticket: 'CIN-1', since: '2026-10-01' })
    ).resolves.toMatchObject({ ok: true, result: { events: [] } })
    expect(calls).toEqual([
      [
        'events',
        { worktreeId: 'wt1', terminalHandle: undefined, ticket: 'CIN-1', since: '2026-10-01' }
      ]
    ])
  })

  it('reads, sets and clears the STOP switch of the caller project', async () => {
    const { send, calls, fleetChanges, wakes } = dispatcherWith({
      stopState: async () => ({ stopped: null }),
      setStop: async () => ({ stopped: { since: 'x', by: 'lead' }, changed: true }),
      clearStop: async () => ({ stopped: null, changed: true })
    })

    await send('game.stopSwitch', { terminalHandle: 'h1' })
    await send('game.stopSwitch', { terminalHandle: 'h1', set: true })
    await send('game.stopSwitch', { terminalHandle: 'h1', set: false })
    await expect(send('game.stopSwitch', { set: 'yes' })).resolves.toMatchObject({ ok: false })

    const caller = { worktreeId: undefined, terminalHandle: 'h1' }
    expect(calls).toEqual([
      ['stopState', caller],
      ['setStop', caller],
      ['clearStop', caller]
    ])
    // Why: the band draws STOP, so setting or clearing it wakes `orca game watch`; a read does not.
    expect(fleetChanges()).toBe(2)
    // Why: each write re-reads the holds on the setup queue; a clear lets held starts run (ORCA-1484).
    expect(wakes()).toBe(2)
  })

  it("reads the caller's game inbox with its filters", async () => {
    const { send, calls } = dispatcherWith({
      inbox: async () => ({ inbox: { key: 'lead', unread: 0, messages: [], newest: 0 } })
    })

    await expect(
      send('game.inbox', { terminalHandle: 'h1', ticket: 'CIN-1', unread: true, markRead: true })
    ).resolves.toMatchObject({ ok: true, result: { inbox: { key: 'lead' } } })
    await expect(send('game.inbox', { markRead: 'yes' })).resolves.toMatchObject({ ok: false })
    expect(calls).toEqual([
      [
        'inbox',
        {
          worktreeId: undefined,
          terminalHandle: 'h1',
          ticket: 'CIN-1',
          unread: true,
          markRead: true
        }
      ]
    ])
  })

  it('asks, lists and answers owner questions, refusing a malformed call', async () => {
    const { send, calls } = dispatcherWith({
      askOwner: async () => ({ question: { id: 'oq_1' } }),
      ownerQuestions: async () => ({ questions: [], open: 0 }),
      answerOwner: async () => ({ delivered: true })
    })

    await expect(
      send('game.ownerAsk', {
        terminalHandle: 'h1',
        ticket: 'CIN-1',
        question: 'Ship it?',
        options: ['Yes', 'No'],
        context: 'PR #4'
      })
    ).resolves.toMatchObject({ ok: true, result: { question: { id: 'oq_1' } } })
    await expect(send('game.ownerQuestions', { all: true })).resolves.toMatchObject({ ok: true })
    await expect(send('game.ownerAnswer', { id: 'oq_1', option: 2 })).resolves.toMatchObject({
      ok: true,
      result: { delivered: true }
    })
    await expect(
      send('game.ownerAsk', { question: 'x', options: ['1', '2', '3', '4', '5', '6', '7'] })
    ).resolves.toMatchObject({ ok: false })
    await expect(send('game.ownerAnswer', { id: 'oq_1', option: 0 })).resolves.toMatchObject({
      ok: false
    })
    await expect(send('game.ownerAnswer', { id: 'oq_1' })).resolves.toMatchObject({ ok: false })
    expect(calls).toEqual([
      [
        'askOwner',
        {
          worktreeId: undefined,
          terminalHandle: 'h1',
          ticket: 'CIN-1',
          question: 'Ship it?',
          options: ['Yes', 'No'],
          context: 'PR #4'
        }
      ],
      ['ownerQuestions', { worktreeId: undefined, terminalHandle: undefined, all: true }],
      [
        'answerOwner',
        {
          worktreeId: undefined,
          terminalHandle: undefined,
          id: 'oq_1',
          option: 2,
          text: undefined,
          via: 'cli'
        }
      ]
    ])
  })
})

describe('game board RPC: Inbox threads (ORCA-878)', () => {
  it("reads the caller's project threads for the person's Inbox", async () => {
    const threads = { threads: [], waiting: [], answered: [] }
    const { send, calls } = dispatcherWith({ inboxThreads: async () => threads })

    await expect(send('game.inboxThreads', { worktreeId: 'wt_1' })).resolves.toMatchObject({
      ok: true,
      result: threads
    })
    expect(calls).toEqual([['inboxThreads', { worktreeId: 'wt_1', terminalHandle: undefined }]])
  })
})

describe('game board RPC: the person answers a member (ORCA-878)', () => {
  it('passes the reply to the board and refuses an empty one', async () => {
    const { send, calls } = dispatcherWith({
      replyToMember: async () => ({ mode: 'answered', delivered: true })
    })

    await expect(
      send('game.ownerReplyToMember', {
        worktreeId: 'wt_1',
        id: 'msg_1',
        text: '8080',
        ticket: 'ORCA-14'
      })
    ).resolves.toMatchObject({ ok: true, result: { mode: 'answered', delivered: true } })
    await expect(
      send('game.ownerReplyToMember', { worktreeId: 'wt_1', id: 'msg_1', text: '' })
    ).resolves.toMatchObject({ ok: false })
    expect(calls).toEqual([
      [
        'replyToMember',
        {
          worktreeId: 'wt_1',
          terminalHandle: undefined,
          id: 'msg_1',
          text: '8080',
          ticket: 'ORCA-14'
        }
      ]
    ])
  })

  it('reads the arcade credits without an action and plays or keeps one with it', async () => {
    const calls: unknown[][] = []
    const runtime = {
      getRuntimeId: () => 'runtime',
      getGameArcade: () => ({
        read: async (caller: unknown) => {
          calls.push(['read', caller])
          return { credits: 1, offer: null }
        },
        apply: async (caller: unknown, action: unknown) => {
          calls.push(['apply', caller, action])
          return { ok: true, arcade: { credits: 0, offer: null } }
        },
        migrate: async (caller: unknown, offers: unknown) => {
          calls.push(['migrate', caller, offers])
          return { ok: true, paid: 2, arcade: { credits: 2, offer: null } }
        }
      })
    } as unknown as OrcaRuntimeService
    const dispatcher = new RpcDispatcher({ runtime, methods: ORCHESTRATOR_GAME_BOARD_METHODS })
    const send = (params: unknown) =>
      dispatcher.dispatch({ id: 'b', authToken: 'test', method: 'game.arcade', params })

    await expect(send({ worktreeId: 'wt_1' })).resolves.toMatchObject({
      ok: true,
      result: { arcade: { credits: 1, offer: null } }
    })
    await expect(send({ worktreeId: 'wt_1', action: 'play' })).resolves.toMatchObject({
      ok: true,
      result: { ok: true, arcade: { credits: 0 } }
    })
    await expect(send({ worktreeId: 'wt_1', action: 'jackpot' })).resolves.toMatchObject({
      ok: false
    })
    await expect(
      send({ worktreeId: 'wt_1', action: 'migrate', offers: ['r-1', 'r-2'] })
    ).resolves.toMatchObject({ ok: true, result: { paid: 2, arcade: { credits: 2 } } })
    await expect(send({ worktreeId: 'wt_1', action: 'migrate' })).resolves.toMatchObject({
      ok: false
    })
    const caller = { worktreeId: 'wt_1', terminalHandle: undefined }
    expect(calls).toEqual([
      ['read', caller],
      ['apply', caller, 'play'],
      ['migrate', caller, ['r-1', 'r-2']]
    ])
  })

  it("lists every project's open owner questions from the runtime", async () => {
    const projects = [{ repoId: 'r1', repoName: 'orca', worktreeId: 'r1::/w', questions: [] }]
    const runtime = {
      getRuntimeId: () => 'runtime',
      listGameOwnerQuestionProjects: async () => projects
    } as unknown as OrcaRuntimeService
    const dispatcher = new RpcDispatcher({ runtime, methods: ORCHESTRATOR_GAME_BOARD_METHODS })

    await expect(
      dispatcher.dispatch({ id: 'b', authToken: 'test', method: 'game.ownerQuestionsAll' })
    ).resolves.toMatchObject({ ok: true, result: { projects } })
  })
})

describe('game board RPC: a member checks a relayed owner answer (ORCA-1281)', () => {
  function runtimeWith() {
    const calls: [string, unknown, unknown?][] = []
    const runtime = {
      getRuntimeId: () => 'runtime',
      getGameBoard: () => ({
        answerOwner: async (args: unknown) => {
          calls.push(['answerOwner', args])
          return { delivered: true }
        }
      }),
      readGameOwnerQuestion: async (args: unknown) => {
        calls.push(['readGameOwnerQuestion', args])
        return { question: { id: 'oq_1' } }
      },
      keepGameOwnerAnswersFromLeadHost: async (args: unknown, fingerprint: unknown) => {
        calls.push(['keep', args, fingerprint])
        return { kept: 1 }
      }
    } as unknown as OrcaRuntimeService
    return {
      dispatcher: new RpcDispatcher({ runtime, methods: ORCHESTRATOR_GAME_BOARD_METHODS }),
      calls
    }
  }

  it('reads one question by id with the caller and its member role', async () => {
    const { dispatcher, calls } = runtimeWith()
    const response = await dispatcher.dispatch({
      id: 'b',
      authToken: 'test',
      method: 'game.ownerQuestion',
      params: { terminalHandle: 'h1', role: 'member', id: 'oq_1' }
    })

    expect(response).toMatchObject({ ok: true, result: { question: { id: 'oq_1' } } })
    expect(calls).toEqual([
      ['readGameOwnerQuestion', { terminalHandle: 'h1', role: 'member', id: 'oq_1' }]
    ])
  })

  it('stamps where the person answered from the transport, never from the params', async () => {
    const { dispatcher, calls } = runtimeWith()
    const answer = (id: string) => ({
      id,
      authToken: 'test',
      method: 'game.ownerAnswer',
      params: { id: 'oq_1', option: 1, via: 'inbox' }
    })
    await dispatcher.dispatch(answer('desktop-ipc'))
    await dispatcher.dispatch(answer('cli-1'))
    await dispatcher.dispatchStreaming(answer('m1'), () => undefined, { clientKind: 'mobile' })

    expect(calls.map(([, args]) => (args as { via: string }).via)).toEqual([
      'inbox',
      'cli',
      'phone'
    ])
  })

  it("hands an import the paired caller's fingerprint, and refuses one over the cap", async () => {
    const { dispatcher, calls } = runtimeWith()
    const params = { dispatchId: 'ctx_1', ticket: 'CIN-1', questions: [{ id: 'oq_1' }] }
    await dispatcher.dispatch(
      { id: 'b', authToken: 'test', method: 'game.ownerQuestionsImport', params },
      { authenticatedCallerFingerprint: 'home-fp' }
    )
    const tooMany = { ...params, questions: Array.from({ length: 201 }, () => ({})) }
    await expect(
      dispatcher.dispatch({
        id: 'c',
        authToken: 'test',
        method: 'game.ownerQuestionsImport',
        params: tooMany
      })
    ).resolves.toMatchObject({ ok: false })

    expect(calls).toEqual([['keep', params, 'home-fp']])
  })
})

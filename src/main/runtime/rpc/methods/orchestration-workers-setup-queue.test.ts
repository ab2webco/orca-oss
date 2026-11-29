import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { OrcaRuntimeService } from '../../orca-runtime'
import { OrchestrationDb } from '../../orchestration/db'
import { WorkerSetupAdmission } from '../../orchestration/worker-setup-admission'
import { ORCHESTRATION_CONTRACT_VERSION } from '../../../../shared/protocol-version'
import { RpcDispatcher } from '../dispatcher'
import type { RpcRequest } from '../core'
import { ORCHESTRATION_METHODS } from './orchestration'
import { ORCHESTRATOR_GAME_BOARD_METHODS } from './orchestrator-game-board'
import { ORCHESTRATOR_GAME_LAUNCH_CANCEL_METHODS } from './orchestrator-game-launch-cancel'
import type { GameMemberSession } from '../../../../shared/orchestrator-game-member-sessions'
import type { GameStop } from '../../../../shared/orchestrator-game-stop-state'

type SetupState = 'running' | 'not_configured' | 'skipped' | 'spawn_failed'

describe('orchestration worker setup queue (ORCA-746)', () => {
  const coordinatorPaneKey = 'tab_coord:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
  let db: OrchestrationDb
  let runtime: OrcaRuntimeService
  let runId: string
  let setupState: SetupState
  let startupPolicy: 'start-immediately' | 'wait-for-setup'
  let setupWaiters: Map<string, (() => void)[]>
  let created: number
  let stop: GameStop | null
  let stopCallers: unknown[]

  beforeEach(() => {
    db = new OrchestrationDb(':memory:')
    runtime = new OrcaRuntimeService()
    runtime.setOrchestrationDb(db)
    runId = db.createRun({
      objective: 'Setup queue',
      coordinatorHandle: 'term_coord',
      coordinatorPaneKey
    }).id
    setupState = 'running'
    startupPolicy = 'start-immediately'
    setupWaiters = new Map()
    created = 0
    stop = null
    stopCallers = []
    vi.spyOn(runtime.getGameBoard(), 'stopState').mockImplementation(async (caller) => {
      stopCallers.push(caller)
      return { stopped: stop }
    })
    vi.spyOn(runtime.getGameBoard(), 'clearStop').mockImplementation(async () => {
      stop = null
      return { stopped: null, changed: true }
    })
    vi.spyOn(runtime, 'getWorkerSetupAdmission').mockReturnValue(
      new WorkerSetupAdmission({
        readMemory: async () => ({
          totalMemory: 16,
          availableMemory: 16,
          swapTotal: null,
          swapUsed: null,
          kernelLevel: null,
          source: 'fallback',
          readAt: 0
        })
      })
    )
    vi.spyOn(runtime, 'getTerminalPaneKey').mockImplementation((handle) =>
      handle === 'term_coord'
        ? coordinatorPaneKey
        : `tab_${handle}:bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb`
    )
    vi.spyOn(runtime, 'getTerminalProcessIncarnation').mockImplementation(
      (handle) => `runtime_test:${handle}:1`
    )
    vi.spyOn(runtime, 'validateOrchestrationAgentLauncher').mockImplementation(() => {})
    vi.spyOn(runtime, 'showTerminal').mockResolvedValue({
      handle: 'term_coord',
      worktreeId: 'repo::parent',
      status: 'running'
    } as never)
    vi.spyOn(runtime, 'showManagedWorktree').mockResolvedValue({
      id: 'repo::parent',
      repoId: 'repo'
    } as never)
    vi.spyOn(runtime, 'showRepo').mockResolvedValue({
      id: 'repo',
      kind: 'git',
      displayName: 'acme'
    } as never)
    vi.spyOn(runtime, 'createManagedWorktree').mockImplementation(async () => {
      created += 1
      return {
        worktree: { id: `repo::w${created}`, repoId: 'repo' },
        startupTerminal: { spawned: true, handle: `term_w${created}` },
        setupReceipt: {
          requested: setupState === 'skipped' ? 'skip' : 'run',
          hookFound: setupState !== 'not_configured',
          startupPolicy,
          state: setupState,
          terminalHandle: setupState === 'running' ? `term_setup${created}` : undefined
        }
      } as never
    })
    vi.spyOn(runtime, 'listTerminals').mockImplementation(
      async () =>
        ({
          terminals: [
            { handle: `term_w${created}`, title: 'Codex' },
            ...(setupState === 'running'
              ? [{ handle: `term_setup${created}`, title: 'Setup' }]
              : [])
          ],
          totalCount: 2,
          truncated: false
        }) as never
    )
    vi.spyOn(runtime, 'waitForTerminal').mockResolvedValue({
      handle: 'term_w1',
      condition: 'tui-idle',
      satisfied: true,
      status: 'running',
      exitCode: null
    })
    vi.spyOn(runtime, 'waitForSetupTerminalCompletion').mockImplementation(
      (handle) =>
        new Promise((resolve) => {
          setupWaiters.set(handle, [
            ...(setupWaiters.get(handle) ?? []),
            () => resolve({ exitCode: 0 })
          ])
        })
    )
    vi.spyOn(runtime, 'getTerminalOrchestrationCliCommand').mockReturnValue('orca')
    vi.spyOn(runtime, 'sendTerminalAgentPrompt').mockResolvedValue({
      handle: 'term_w1',
      accepted: true,
      bytesWritten: 1
    })
    vi.spyOn(runtime, 'waitForAgentComposerReady').mockResolvedValue({
      ready: true,
      proven: true,
      state: 'ready',
      signal: 'codex-composer-prompt',
      waitedMs: 1
    })
  })

  afterEach(() => db.close())

  async function startWorker(name: string, overrides: Record<string, unknown> = {}) {
    const task = db.createTask({ spec: `task ${name}`, runId })
    const method = ORCHESTRATION_METHODS.find((one) => one.name === 'orchestration.workerStart')!
    const params = method.params!.parse({
      task: task.id,
      from: 'term_coord',
      worktree: 'new-child',
      name,
      displayName: name.toUpperCase(),
      agent: 'codex',
      setupAdmission: 'queue',
      ...overrides
    })
    const result = (await method.handler(params, { runtime })) as Record<string, unknown>
    return { result, task }
  }

  const finishSetup = (handle: string): void => {
    for (const resolve of setupWaiters.get(handle) ?? []) {
      resolve()
    }
  }

  const settle = () => new Promise((resolve) => setTimeout(resolve, 0))

  it('starts four members one setup at a time and says the rest are queued', async () => {
    const started = await Promise.all(['a', 'b', 'c', 'd'].map((name) => startWorker(name)))

    expect(started.map(({ result }) => result.state)).toEqual([
      'ready',
      'queued',
      'queued',
      'queued'
    ])
    expect(started[2].result).toMatchObject({
      runId,
      taskId: started[2].task.id,
      setupQueue: { position: 2, waitingOn: 'the setup slot, held by acme · A' }
    })
    expect(started[1].result).not.toHaveProperty('dispatchId')
    // Why: no dispatch while queued, so a restart leaves a ready task the lead can relaunch.
    expect(db.getDispatchContext(started[1].task.id)).toBeUndefined()
    expect(db.getTask(started[1].task.id)?.status).toBe('ready')
    expect(created).toBe(1)

    finishSetup('term_setup1')
    await vi.waitFor(() => expect(created).toBe(2))
    await settle()
    expect(created).toBe(2)
    await vi.waitFor(() =>
      expect(db.getDispatchContext(started[1].task.id)?.status).toBe('dispatched')
    )

    finishSetup('term_setup2')
    await vi.waitFor(() => expect(created).toBe(3))
  })

  it.each<SetupState>(['not_configured', 'skipped', 'spawn_failed'])(
    'frees the slot at once when the new worktree runs no setup (%s)',
    async (state) => {
      setupState = state
      await startWorker('a').catch(() => undefined)
      const second = await startWorker('b').catch(() => undefined)

      expect(second?.result.state).not.toBe('queued')
      expect(created).toBe(2)
    }
  )

  it('frees the slot once an agent that waits for setup sees it finish', async () => {
    startupPolicy = 'wait-for-setup'
    await startWorker('a')
    const second = await startWorker('b')

    expect(second.result.state).toBe('ready')
  })

  it('frees the slot when the worktree cannot be created', async () => {
    vi.mocked(runtime.createManagedWorktree).mockRejectedValueOnce(new Error('disk full'))
    const first = await startWorker('a')
    const second = await startWorker('b')

    expect(first.result.state).toBe('failed')
    expect(second.result.state).toBe('ready')
  })

  it('tells the lead when a queued start fails once it runs', async () => {
    await startWorker('a')
    const queued = await startWorker('b')
    vi.mocked(runtime.createManagedWorktree).mockRejectedValueOnce(new Error('disk full'))

    finishSetup('term_setup1')
    await vi.waitFor(() =>
      expect(db.getInbox(10).map((one) => one.subject)).toContain(
        'Queued start of B failed: disk full'
      )
    )
    expect(queued.result.state).toBe('queued')
  })

  it('answers a queued start through the RPC path, and its retry with the same place', async () => {
    const dispatcher = new RpcDispatcher({ runtime, methods: ORCHESTRATION_METHODS })
    const request = (task: string, requestId: string): RpcRequest => ({
      id: `rpc_${requestId}`,
      authToken: 'caller-token',
      orchestrationContractVersion: ORCHESTRATION_CONTRACT_VERSION,
      orchestrationRequestId: requestId,
      method: 'orchestration.workerStart',
      params: {
        task,
        from: 'term_coord',
        worktree: 'new-child',
        name: requestId,
        displayName: requestId.toUpperCase(),
        agent: 'codex',
        setupAdmission: 'queue'
      }
    })
    const first = db.createTask({ spec: 'a', runId })
    const second = db.createTask({ spec: 'b', runId })

    expect(await dispatcher.dispatch(request(first.id, 'a'))).toMatchObject({
      ok: true,
      result: { state: 'ready' }
    })
    const queued = await dispatcher.dispatch(request(second.id, 'b'))
    const retried = await dispatcher.dispatch({ ...request(second.id, 'b'), id: 'rpc_b_retry' })

    expect(queued).toMatchObject({
      ok: true,
      result: {
        state: 'queued',
        setupQueue: { position: 1, waitingOn: 'the setup slot, held by acme · A' }
      }
    })
    expect(retried).toMatchObject({
      ok: true,
      result: {
        state: 'queued',
        setupQueue: { position: 1, waitingOn: 'the setup slot, held by acme · A' }
      }
    })
    expect(runtime.getWorkerSetupAdmission().queued()).toHaveLength(1)
  })

  it('leaves starts that do not ask for the queue alone', async () => {
    const started = await Promise.all(
      ['a', 'b'].map((name) => startWorker(name, { setupAdmission: undefined }))
    )

    expect(started.map(({ result }) => result.state)).toEqual(['ready', 'ready'])
  })

  it("holds a queued start while the lead's project is on STOP, and game resume starts it (ORCA-1484)", async () => {
    await startWorker('a')
    const queued = await startWorker('b')
    expect(queued.result.state).toBe('queued')

    stop = { since: '2026-11-28T10:00:00.000Z', by: 'lead' }
    finishSetup('term_setup1')
    await settle()
    await settle()
    expect(created).toBe(1)
    expect(db.getDispatchContext(queued.task.id)).toBeUndefined()
    expect(runtime.getWorkerSetupAdmission().queued()).toMatchObject([
      { taskId: queued.task.id, waitingOn: "the project's STOP" }
    ])

    const board = new RpcDispatcher({ runtime, methods: ORCHESTRATOR_GAME_BOARD_METHODS })
    await expect(
      board.dispatch({
        id: 'resume',
        authToken: 'test',
        method: 'game.stopSwitch',
        params: { terminalHandle: 'term_coord', set: false }
      })
    ).resolves.toMatchObject({ ok: true, result: { stopped: null } })
    await vi.waitFor(() => expect(created).toBe(2))
    await vi.waitFor(() => expect(db.getDispatchContext(queued.task.id)?.status).toBe('dispatched'))
    // Why the lead's worktree, not its pane: the start may wait past that pane's life.
    expect(stopCallers).toContainEqual({ worktreeId: 'repo::parent' })
    expect(stopCallers).not.toContainEqual(
      expect.objectContaining({ terminalHandle: 'term_coord' })
    )
  })

  describe('a queued launch can be taken out of the queue (ORCA-1480, ORCA-1079)', () => {
    type Store = {
      read: (key: string) => Promise<{ ok: true; members: GameMemberSession[] }>
      remove: (key: string, tickets: readonly string[]) => Promise<GameMemberSession[]>
    }
    let saved: GameMemberSession[]
    let removed: string[][]

    const memberOf = (ticket: string, taskId: string): GameMemberSession => ({
      ticket,
      name: null,
      runId,
      taskId,
      dispatchId: null,
      worktreeId: null,
      branch: null,
      agent: 'codex',
      accountId: null,
      account: null,
      sessionId: null,
      lastState: 'queued',
      launchedAt: '2026-11-29T10:00:00.000Z',
      updatedAt: '2026-11-29T10:00:00.000Z'
    })

    // Why the casts: the project and the saved members file need a real repo and userData.
    beforeEach(() => {
      saved = []
      removed = []
      const internals = runtime as unknown as {
        gameBoardProjectOf: () => Promise<{ key: string; isMember: boolean }>
        gameMemberSessions: Store
      }
      vi.spyOn(internals, 'gameBoardProjectOf').mockResolvedValue({
        key: 'repo:repo',
        isMember: false
      })
      vi.spyOn(internals.gameMemberSessions, 'read').mockImplementation(async () => ({
        ok: true,
        members: saved
      }))
      vi.spyOn(internals.gameMemberSessions, 'remove').mockImplementation(async (_, tickets) => {
        removed.push([...tickets])
        saved = saved.filter((one) => !tickets.includes(one.ticket))
        return saved
      })
    })

    const cancel = (key: string) =>
      new RpcDispatcher({ runtime, methods: ORCHESTRATOR_GAME_LAUNCH_CANCEL_METHODS }).dispatch({
        id: `cancel_${key}`,
        authToken: 'test',
        method: 'game.launchCancel',
        params: { terminalHandle: 'term_coord', key }
      })

    it('game.launchCancel withdraws it: the freed slot never starts it, and its task ends', async () => {
      const first = await startWorker('a')
      const queued = await startWorker('b')
      saved = [memberOf('ORCA-1', first.task.id), memberOf('ORCA-2', queued.task.id)]

      await expect(cancel('orca-2')).resolves.toMatchObject({
        ok: true,
        result: {
          ticket: 'ORCA-2',
          taskId: queued.task.id,
          waitedOn: 'the setup slot, held by acme · A'
        }
      })
      expect(runtime.getWorkerSetupAdmission().queued()).toEqual([])
      expect(removed).toEqual([['ORCA-2']])

      finishSetup('term_setup1')
      await settle()
      await settle()
      expect(created).toBe(1)
      expect(db.getDispatchContext(queued.task.id)).toBeUndefined()
      expect(db.getTask(queued.task.id)?.status).toBe('failed')
    })

    it('refuses a launch already past the queue, which only a stop ends', async () => {
      const first = await startWorker('a')
      saved = [memberOf('ORCA-1', first.task.id)]

      await expect(cancel('ORCA-1')).resolves.toMatchObject({
        ok: false,
        error: { message: expect.stringContaining('its launch already started') }
      })
      expect(removed).toEqual([])
    })

    it('resume-members --discard withdraws a queued start of that ticket', async () => {
      const first = await startWorker('a')
      const queued = await startWorker('b')
      saved = [memberOf('ORCA-1', first.task.id), memberOf('ORCA-2', queued.task.id)]

      await expect(
        runtime.discardGameMembers({ terminalHandle: 'term_coord', tickets: ['ORCA-2'] })
      ).resolves.toEqual({ discarded: ['ORCA-2'], setAside: null, withdrawn: ['ORCA-2'] })

      finishSetup('term_setup1')
      await settle()
      await settle()
      expect(created).toBe(1)
      expect(db.getDispatchContext(queued.task.id)).toBeUndefined()
    })
  })
})

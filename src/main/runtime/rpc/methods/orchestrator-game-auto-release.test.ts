import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { GameAgent, OrchestratorGameState } from '../../../../shared/orchestrator-game-state'
import { OrcaRuntimeService } from '../../orca-runtime'
import { OrchestrationDb } from '../../orchestration/db'
import { OrchestrationError } from '../../orchestration/orchestration-error'
import type { RpcContext } from '../core'
import { ORCHESTRATION_METHODS } from './orchestration'
import { ORCHESTRATOR_GAME_METHODS } from './orchestrator-game'
import { ORCHESTRATION_FEDERATION_RELEASE_RUNTIME_CAPABILITY } from '../../../../shared/protocol-version'
import { gameFleetReportOf } from '../../../../shared/orchestrator-game-fleet-verbs'

const COORD_PANE = 'tab_coord:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
const WORKER_PANE = 'tab_worker:bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb'

const merged = {
  provider: 'github' as const,
  number: 41,
  title: 'Cartelera',
  url: 'https://github.com/o/r/pull/41',
  state: 'merged' as const,
  ci: 'success' as const
}

const queuedPr = { ...merged, state: 'open' as const }

// Why: the project's merge queue lists the member's PR, as the lead's state publishes it.
const queuedProject = {
  reviews: null,
  todo: null,
  queue: {
    provider: 'github' as const,
    entries: [
      { id: 'q1', title: 'x', url: merged.url, position: 1, state: 'checks' as const, since: null }
    ]
  }
}

const lead: GameAgent = {
  paneKey: COORD_PANE,
  displayName: 'Lead',
  agentType: 'claude',
  state: 'idle',
  toolName: null,
  isLeader: true,
  terminalHandle: 'term_coord'
}

const memberOf = (overrides: Partial<GameAgent> = {}): GameAgent => ({
  paneKey: WORKER_PANE,
  displayName: 'ORCA-41 Cartelera',
  agentType: 'codex',
  state: 'done',
  toolName: null,
  isLeader: false,
  isMember: true,
  terminalHandle: 'term_worker',
  review: merged,
  // Why: the turn that sent worker_done ends right after it.
  stateSince: Date.now(),
  ...overrides
})

// Why: the owner saw finished members stay in the Panel and fleet for hours, holding slots (ORCA-864).
describe('a lead game state releases a local member whose work landed (ORCA-864)', () => {
  let db: OrchestrationDb
  let runtime: OrcaRuntimeService
  let ctx: RpcContext
  let postEvent: ReturnType<typeof vi.fn>

  beforeEach(() => {
    db = new OrchestrationDb(':memory:')
    runtime = new OrcaRuntimeService()
    runtime.setOrchestrationDb(db)
    const worker = (handle: string) => handle === 'term_worker'
    vi.spyOn(runtime, 'getTerminalPaneKey').mockImplementation((handle) =>
      handle === 'term_coord' ? COORD_PANE : worker(handle) ? WORKER_PANE : null
    )
    vi.spyOn(runtime, 'getTerminalProcessIncarnation').mockImplementation((handle) =>
      worker(handle) ? 'runtime_test:term_worker:1' : null
    )
    vi.spyOn(runtime, 'getOrchestrationDispatchAuthority').mockImplementation((handle) =>
      worker(handle)
        ? ({
            terminalHandle: handle,
            paneKey: WORKER_PANE,
            processIncarnation: 'runtime_test:term_worker:1',
            hostScope: { kind: 'local', hostId: 'local' }
          } as never)
        : null
    )
    vi.spyOn(runtime, 'validateOrchestrationAgentLauncher').mockImplementation(() => {})
    vi.spyOn(runtime, 'showTerminal').mockImplementation(
      async (handle) => ({ handle, worktreeId: 'repo::worktree', status: 'running' }) as never
    )
    vi.spyOn(runtime, 'showManagedTerminalWorkspace').mockResolvedValue({
      id: 'repo::worktree'
    } as never)
    vi.spyOn(runtime, 'createTerminal').mockResolvedValue({
      handle: 'term_worker',
      worktreeId: 'repo::worktree',
      title: 'worker'
    })
    vi.spyOn(runtime, 'waitForTerminal').mockResolvedValue({
      handle: 'term_worker',
      condition: 'tui-idle',
      satisfied: true,
      status: 'running',
      exitCode: null
    })
    vi.spyOn(runtime, 'getTerminalOrchestrationCliCommand').mockReturnValue('orca')
    vi.spyOn(runtime, 'sendTerminalAgentPrompt').mockResolvedValue({
      handle: 'term_worker',
      accepted: true,
      bytesWritten: 1
    })
    vi.spyOn(runtime, 'isTerminalRunningAgent').mockResolvedValue(true)
    vi.spyOn(runtime, 'getExactWorkerProviderSession').mockReturnValue(null)
    vi.spyOn(runtime, 'readTerminal').mockResolvedValue({
      handle: 'term_worker',
      status: 'running',
      tail: ['done'],
      truncated: false,
      nextCursor: '1'
    })
    vi.spyOn(runtime, 'closeTerminal').mockResolvedValue({
      handle: 'term_worker',
      closed: true
    } as never)
    vi.spyOn(runtime, 'notifyMessageArrived').mockImplementation(() => {})
    ;(
      runtime as unknown as { inspectTerminalProcessIncarnationLiveness: () => Promise<string> }
    ).inspectTerminalProcessIncarnationLiveness = async () => 'live'
    postEvent = vi.fn().mockResolvedValue({ posted: true })
    vi.spyOn(runtime, 'getGameBoard').mockReturnValue({ postEvent } as never)
    ctx = { runtime }
  })

  afterEach(() => {
    db.close()
    vi.restoreAllMocks()
  })

  async function call(methods: typeof ORCHESTRATION_METHODS, name: string, params: unknown) {
    const method = methods.find((one) => one.name === name)!
    return method.handler(method.params ? method.params.parse(params) : undefined, ctx)
  }

  async function startMember(reportWorkerDone: boolean): Promise<string> {
    const runId = db.createRun({
      objective: 'game',
      coordinatorHandle: 'term_coord',
      coordinatorPaneKey: COORD_PANE
    }).id
    const task = db.createTask({ spec: 'ORCA-41', runId })
    const { dispatchId } = (await call(ORCHESTRATION_METHODS, 'orchestration.workerStart', {
      task: task.id,
      from: 'term_coord',
      agent: 'codex'
    })) as { dispatchId: string }
    if (reportWorkerDone) {
      db.settleWorkerReport({ taskId: task.id, dispatchId, outcome: 'succeeded', result: 'done' })
    }
    return dispatchId
  }

  async function leadReads(
    member: GameAgent,
    extra: Partial<OrchestratorGameState> = {}
  ): Promise<OrchestratorGameState> {
    vi.spyOn(runtime, 'getOrchestratorGameState').mockResolvedValue({
      role: 'lead',
      agents: [lead, member],
      config: { scene: 'quest' },
      ...extra
    } as OrchestratorGameState)
    return (await call(ORCHESTRATOR_GAME_METHODS, 'game.state', {
      worktreeId: 'wt-lead',
      paneKey: COORD_PANE
    })) as OrchestratorGameState
  }

  it('closes its terminal, drops its row and posts one line for the lead', async () => {
    const dispatchId = await startMember(true)

    const state = await leadReads(memberOf())

    expect(state.agents.map((agent) => agent.paneKey)).toEqual([COORD_PANE])
    await vi.waitFor(() => expect(postEvent).toHaveBeenCalledTimes(1))
    expect(runtime.closeTerminal).toHaveBeenCalledWith('term_worker')
    expect(db.getWorkerTerminalResourceByOwner(dispatchId)?.release_state).toBe('released')
    expect(postEvent).toHaveBeenCalledWith(
      expect.objectContaining({
        worktreeId: 'wt-lead',
        kind: 'stopped',
        ticket: 'ORCA-41',
        key: `auto-release:${dispatchId}`,
        text: 'Released automatically: PR #41 merged after worker_done; its terminal closed.'
      })
    )
    await leadReads(memberOf())
    expect(postEvent).toHaveBeenCalledTimes(1)
  })

  // ORCA-887: the lead's poll never sees this member merged, so its rewards read the recorded merge.
  it('records the merge with its review before dropping the row, once', async () => {
    await startMember(true)
    const member = memberOf({
      worktree: { id: 'wt-41', branch: 'feat/orca-41', displayName: 'orca-41' },
      review: { ...merged, perfectMerge: true }
    })

    const state = await leadReads(member)

    expect(state.agents.map((agent) => agent.paneKey)).toEqual([COORD_PANE])
    expect(postEvent).toHaveBeenCalledWith({
      worktreeId: 'wt-lead',
      kind: 'merged',
      ticket: 'ORCA-41',
      text: 'PR #41 merged',
      key: 'merged ORCA-41 #41',
      merge: { provider: 'github', number: 41, worktreeId: 'wt-41', perfect: true }
    })
    await leadReads(member)
    expect(postEvent.mock.calls.filter(([one]) => one.kind === 'merged')).toHaveLength(1)
  })

  // Why (ORCA-1170): auto-release frees the member with no history record, so its merge paid nobody.
  it("pays the merge to the member's character before releasing it, once", async () => {
    const pay = vi.spyOn(runtime, 'payGameMerge').mockResolvedValue(true)
    await startMember(true)
    const member = memberOf({
      displayName: 'Arturo · ORCA-41 Cartelera',
      worktree: { id: 'wt-41', branch: 'feat/orca-41', displayName: 'orca-41' },
      review: merged
    })

    const state = await leadReads(member)
    await leadReads(member)

    expect(state.agents.map((agent) => agent.paneKey)).toEqual([COORD_PANE])
    expect(pay.mock.calls).toEqual([
      [
        { worktreeId: 'wt-lead' },
        { character: { key: 'arthur', name: 'Arturo' }, number: 41 },
        'ORCA-41'
      ]
    ])
  })

  it('never touches a member its live state reports working (ORCA-862)', async () => {
    await startMember(true)
    const request = vi.spyOn(db, 'requestWorkerTerminalRelease')

    const state = await leadReads(memberOf({ state: 'working' }))

    expect(state.agents).toHaveLength(2)
    expect(request).not.toHaveBeenCalled()
    expect(runtime.closeTerminal).not.toHaveBeenCalled()
  })

  // Why (ORCA-1424): a finished member's recurring wake kept it working on a queued PR, holding its slot.
  it('closes a reported member whose PR is in the merge queue, though a wake keeps it working (ORCA-1427)', async () => {
    const dispatchId = await startMember(true)

    const state = await leadReads(memberOf({ state: 'working', review: queuedPr }), {
      project: queuedProject
    })

    expect(state.agents.map((agent) => agent.paneKey)).toEqual([COORD_PANE])
    await vi.waitFor(() => expect(postEvent).toHaveBeenCalledTimes(1))
    expect(runtime.closeTerminal).toHaveBeenCalledWith('term_worker')
    expect(db.getWorkerTerminalResourceByOwner(dispatchId)?.release_state).toBe('released')
    expect(postEvent.mock.calls[0]?.[0].text).toBe(
      'Released automatically: PR #41 in the merge queue after worker_done; its terminal closed.'
    )
  })

  it('leaves a member whose PR merged but that never sent worker_done', async () => {
    await startMember(false)
    const request = vi.spyOn(db, 'requestWorkerTerminalRelease')

    const state = await leadReads(memberOf())

    expect(state.agents).toHaveLength(2)
    expect(request).not.toHaveBeenCalled()
  })

  // Why: a member chains its next PR after worker_done and sits idle while that PR's CI runs.
  it('never touches a member that worked past its worker_done on a chained PR', async () => {
    await startMember(true)
    const request = vi.spyOn(db, 'requestWorkerTerminalRelease')

    const laterTurn = await leadReads(
      memberOf({ state: 'idle', stateSince: Date.now() + 20 * 60_000 })
    )
    const nextPrOpen = await leadReads(
      memberOf({
        review: { ...merged, number: 42, state: 'open' },
        workItem: {
          provider: 'plane',
          identifier: 'ORCA-41',
          title: 'Cartelera',
          url: 'u',
          status: 'Done',
          statusGroup: 'done'
        }
      })
    )

    expect(laterTurn.agents).toHaveLength(2)
    expect(nextPrOpen.agents).toHaveLength(2)
    expect(request).not.toHaveBeenCalled()
    expect(runtime.closeTerminal).not.toHaveBeenCalled()
    expect(postEvent).not.toHaveBeenCalled()
  })

  it('keeps a member a human typed in, says why once, and does not retry', async () => {
    await startMember(true)
    db.markWorkerTerminalUserOwned(WORKER_PANE)

    await leadReads(memberOf())
    await vi.waitFor(() => expect(postEvent).toHaveBeenCalledTimes(1))
    const again = await leadReads(memberOf())

    expect(runtime.closeTerminal).not.toHaveBeenCalled()
    expect(again.agents).toHaveLength(2)
    expect(postEvent).toHaveBeenCalledTimes(1)
    expect(postEvent.mock.calls[0]?.[0].text).toMatch(
      /^Not released automatically \(PR #41 merged\): kept as user_takeover\. Someone typed/
    )
  })
})

// Why: m1 rows stayed in the fleet for merged members whose host worktree was already gone (ORCA-943).
describe('a lead game state settles a remote member its host has nothing left of (ORCA-943)', () => {
  let db: OrchestrationDb
  let runtime: OrcaRuntimeService
  let postEvent: ReturnType<typeof vi.fn>

  beforeEach(() => {
    db = new OrchestrationDb(':memory:')
    runtime = new OrcaRuntimeService()
    runtime.setOrchestrationDb(db)
    vi.spyOn(runtime, 'notifyMessageArrived').mockImplementation(() => {})
    postEvent = vi.fn().mockResolvedValue({ posted: true })
    vi.spyOn(runtime, 'getGameBoard').mockReturnValue({ postEvent } as never)
  })

  afterEach(() => {
    db.close()
    vi.restoreAllMocks()
  })

  function remoteMember(reported: boolean): string {
    const runId = db.createRun({
      objective: 'game',
      coordinatorHandle: 'term_coord',
      coordinatorPaneKey: COORD_PANE
    }).id
    const task = db.createTask({ spec: 'ORCA-774', taskTitle: 'ORCA-774', runId })
    const { dispatch } = db.createStartingWorkerDispatch({
      taskId: task.id,
      startOptions: { on: 'env_m1', serverName: 'm1' },
      federation: {
        environmentId: 'env_m1',
        environmentName: 'm1',
        peerFingerprint: 'fp_m1',
        protocolVersion: 1
      }
    })
    db.markWorkerDispatchReady(dispatch.id)
    if (reported) {
      db.settleWorkerReport({
        taskId: task.id,
        dispatchId: dispatch.id,
        outcome: 'succeeded',
        result: 'done'
      })
    }
    return dispatch.id
  }

  const goneRow = (dispatchId: string): GameAgent =>
    memberOf({
      paneKey: `remote:${dispatchId}`,
      displayName: 'ORCA-774',
      terminalHandle: undefined,
      review: undefined,
      stateSince: undefined,
      remote: { host: 'm1', environmentId: 'env_m1', stateKnown: true, gone: true }
    })

  async function leadReads(
    member: GameAgent,
    extra: Partial<OrchestratorGameState> = {}
  ): Promise<OrchestratorGameState> {
    vi.spyOn(runtime, 'getOrchestratorGameState').mockResolvedValue({
      role: 'lead',
      agents: [lead, member],
      config: { scene: 'quest' },
      ...extra
    } as OrchestratorGameState)
    const method = ORCHESTRATOR_GAME_METHODS.find((one) => one.name === 'game.state')!
    return (await method.handler(
      method.params!.parse({ worktreeId: 'wt-lead', paneKey: COORD_PANE }),
      { runtime }
    )) as OrchestratorGameState
  }

  it('marks it released once its host no longer knows the dispatch, and says so once', async () => {
    const dispatchId = remoteMember(true)
    const call = vi
      .spyOn(runtime, 'callOrchestrationWorkerServer')
      .mockRejectedValue(new OrchestrationError('dispatch_not_found', 'gone'))

    await leadReads(goneRow(dispatchId))

    await vi.waitFor(() => expect(db.getWorkerDispatch(dispatchId)?.stage).toBe('released'))
    await vi.waitFor(() => expect(postEvent).toHaveBeenCalledTimes(1))
    expect(call.mock.calls.map((one) => one[1])).toEqual(['orchestration.federationShow'])
    expect(postEvent.mock.calls[0]?.[0]).toMatchObject({
      ticket: 'ORCA-774',
      key: `auto-release:${dispatchId}`,
      text: 'Released automatically: nothing of it is left on m1 after worker_done.'
    })
  })

  // Why (ORCA-1027): a start m1 refused read "after worker_done", which hid the refusal.
  it('names a failed start and its reason instead of a worker_done it never sent', async () => {
    const runId = db.createRun({
      objective: 'game',
      coordinatorHandle: 'term_coord',
      coordinatorPaneKey: COORD_PANE
    }).id
    const task = db.createTask({ spec: 'ORCA-774', taskTitle: 'ORCA-774', runId })
    const { dispatch } = db.createStartingWorkerDispatch({
      taskId: task.id,
      startOptions: { on: 'env_m1', serverName: 'm1' },
      federation: {
        environmentId: 'env_m1',
        environmentName: 'm1',
        peerFingerprint: 'fp_m1',
        protocolVersion: 1
      }
    })
    const reason = 'm1 refused the start: scloud@netsat.co is not a Claude account on this host.'
    db.failWorkerStart(dispatch.id, 'remote_attach', reason)
    vi.spyOn(runtime, 'callOrchestrationWorkerServer').mockRejectedValue(
      new OrchestrationError('dispatch_not_found', 'gone')
    )
    const row = goneRow(dispatch.id)

    await leadReads({ ...row, remote: { ...row.remote!, startFailed: true, startError: reason } })

    await vi.waitFor(() => expect(postEvent).toHaveBeenCalledTimes(1))
    expect(postEvent.mock.calls[0]?.[0]).toMatchObject({
      ticket: 'ORCA-774',
      text: `Released automatically: its start on m1 failed (${reason}); nothing of it is left there.`
    })
  })

  it('keeps it while its host still has its worktree, or when it never sent worker_done', async () => {
    const kept = remoteMember(true)
    const unreported = remoteMember(false)
    vi.spyOn(runtime, 'callOrchestrationWorkerServer').mockImplementation(async (_env, method) =>
      method === 'orchestration.federationShow'
        ? {
            attachment: {
              effects: [{ kind: 'worktree', action: 'created', id: 'repo::/home/m1/orca-774' }]
            },
            observation: { status: 'gone' }
          }
        : { worktree: { id: 'repo::/home/m1/orca-774' } }
    )

    const state = await leadReads(goneRow(kept))
    await leadReads(goneRow(unreported))
    await new Promise((resolve) => setTimeout(resolve, 0))

    expect(state.agents).toHaveLength(2)
    expect(db.getWorkerDispatch(kept)?.stage).not.toBe('released')
    expect(db.getWorkerDispatch(unreported)?.stage).not.toBe('released')
    expect(postEvent).not.toHaveBeenCalled()
  })

  // Why (ORCA-1424): a finished member on m1 kept its slot and re-ran suites on its queued PR.
  it('releases a reported member on its paired host once its PR is in the merge queue, freeing its slot (ORCA-1427)', async () => {
    const dispatchId = remoteMember(true)
    vi.spyOn(runtime, 'resolveOrchestrationWorkerServer').mockReturnValue({
      environmentId: 'env_m1',
      name: 'm1',
      peerFingerprint: 'fp_m1'
    } as never)
    const call = vi
      .spyOn(runtime, 'callOrchestrationWorkerServer')
      .mockImplementation(async (_env, method) =>
        method === 'status.get'
          ? { capabilities: [ORCHESTRATION_FEDERATION_RELEASE_RUNTIME_CAPABILITY] }
          : { dispatchId, state: 'released', closedTerminals: ['term_m1'], removedWorktree: null }
      )
    const onHost = memberOf({
      paneKey: `remote:${dispatchId}`,
      displayName: 'ORCA-41',
      terminalHandle: undefined,
      state: 'working',
      review: queuedPr,
      remote: { host: 'm1', environmentId: 'env_m1', stateKnown: true, ticketDone: true }
    })
    const hosts = [
      { host: 'local', cap: 2, status: 'ok' as const },
      { host: 'm1', id: 'env_m1', cap: 1, status: 'ok' as const }
    ]

    const state = await leadReads(onHost, { project: queuedProject, hosts })

    await vi.waitFor(() => expect(db.getWorkerDispatch(dispatchId)?.stage).toBe('released'))
    expect(call).toHaveBeenCalledWith(
      'env_m1',
      'orchestration.federationRelease',
      { dispatchId },
      expect.anything(),
      undefined
    )
    expect(state.agents.map((agent) => agent.paneKey)).toEqual([COORD_PANE])
    const m1 = gameFleetReportOf(state).hosts?.find((one) => one.host === 'm1')
    expect(m1).toMatchObject({ running: 0, free: 1 })
  })
})

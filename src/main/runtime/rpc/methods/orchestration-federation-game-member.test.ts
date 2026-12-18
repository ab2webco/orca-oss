import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi, type MockInstance } from 'vitest'
import { liveInjectedClaudePtyAccounts } from '../../../claude-accounts/live-pty-account-state'
import type { RuntimeRpcResponse } from '../../../../shared/runtime-rpc-envelope'
import {
  GAME_MEMBER_MCP_GRANT_RUNTIME_CAPABILITY,
  GAME_MEMBER_PERMISSION_RUNTIME_CAPABILITY,
  ORCHESTRATION_FEDERATION_GAME_EFFORT_PLAN_PUSH_RUNTIME_CAPABILITY,
  ORCHESTRATION_FEDERATION_GAME_EFFORT_PLAN_RUNTIME_CAPABILITY,
  ORCHESTRATION_FEDERATION_GAME_MEMBER_RUNTIME_CAPABILITY,
  ORCHESTRATION_FEDERATION_GAME_SCENE_RUNTIME_CAPABILITY
} from '../../../../shared/protocol-version'
import { gameKindEffortPlanOf } from '../../../../shared/orchestrator-game-effort-plan'
import { pushFederatedGameEffortPlan } from './orchestration-federation-effort-plan'
import { OrcaRuntimeService } from '../../orca-runtime'
import { OrchestrationDb } from '../../orchestration/db'
import { WorkerSetupAdmission } from '../../orchestration/worker-setup-admission'
import type { OrchestrationEnvironmentTransport } from '../../orchestration/environment-transport'
import { RpcDispatcher } from '../dispatcher'
import { ORCHESTRATION_METHODS } from './orchestration'
import { createFederationWorkerStartRequest as startRequest } from './orchestration-federation-test-request'
import { configureWorkerRuntime } from './orchestration-federation-worker-runtime-mocks'

const GAME_MEMBER_FIELDS = ['game', 'setupAdmission'] as const
const SCENE = { id: 'file:mario-bros', text: '{"name":"Mario Bros"}' }
const PLAN = { ticket: 'ORCA-12', plan: gameKindEffortPlanOf('review') }

// Why: an older remote's attach schema strips unknown fields, so a game member sent
// there without a capability check becomes a silent plain worker (ORCA-792).
describe('federated game members across versions', () => {
  let homeDb: OrchestrationDb
  let workerDb: OrchestrationDb
  let homeRuntime: OrcaRuntimeService
  let workerRuntime: OrcaRuntimeService
  let homeDispatcher: RpcDispatcher
  let workerCapabilities: string[]
  let attachParams: Record<string, unknown>[]
  let workerAdmission: WorkerSetupAdmission
  let homeAdmission: WorkerSetupAdmission
  let readLeadScene: MockInstance<OrcaRuntimeService['readCallerGameScene']>

  function useOlderWorkerBuild(): void {
    workerCapabilities = workerCapabilities.filter(
      (capability) => capability !== ORCHESTRATION_FEDERATION_GAME_MEMBER_RUNTIME_CAPABILITY
    )
  }

  function useBuildWithoutScenes(): void {
    workerCapabilities = workerCapabilities.filter(
      (capability) => capability !== ORCHESTRATION_FEDERATION_GAME_SCENE_RUNTIME_CAPABILITY
    )
  }

  beforeEach(() => {
    homeDb = new OrchestrationDb(':memory:')
    workerDb = new OrchestrationDb(':memory:')
    workerRuntime = new OrcaRuntimeService()
    workerRuntime.setOrchestrationDb(workerDb)
    configureWorkerRuntime(workerRuntime)
    const readMemory = async () => ({
      totalMemory: 16,
      availableMemory: 16,
      swapTotal: null,
      swapUsed: null,
      kernelLevel: null,
      source: 'fallback' as const,
      readAt: 0
    })
    workerAdmission = new WorkerSetupAdmission({ readMemory })
    homeAdmission = new WorkerSetupAdmission({ readMemory, retryMs: 5 })
    vi.spyOn(workerRuntime, 'getWorkerSetupAdmission').mockReturnValue(workerAdmission)
    const workerDispatcher = new RpcDispatcher({
      runtime: workerRuntime,
      methods: ORCHESTRATION_METHODS
    })
    workerCapabilities = [...(workerRuntime.getStatus().capabilities ?? [])]
    attachParams = []
    const transport: OrchestrationEnvironmentTransport = {
      resolve: () => ({
        environmentId: 'environment_windows',
        name: 'windows',
        peerFingerprint: 'windows_peer_fingerprint'
      }),
      call: async (_selector, method, params, _timeoutMs, envelope) => {
        if (method === 'status.get') {
          return {
            id: 'status',
            ok: true,
            result: { ...workerRuntime.getStatus(), capabilities: workerCapabilities },
            _meta: { runtimeId: workerRuntime.getRuntimeId() }
          }
        }
        const sent = { ...(params as Record<string, unknown>) }
        if (method === 'orchestration.federationAttachStart') {
          attachParams.push({ ...sent })
          if (
            !workerCapabilities.includes(ORCHESTRATION_FEDERATION_GAME_MEMBER_RUNTIME_CAPABILITY)
          ) {
            for (const field of GAME_MEMBER_FIELDS) {
              delete sent[field]
            }
          }
          if (
            !workerCapabilities.includes(ORCHESTRATION_FEDERATION_GAME_SCENE_RUNTIME_CAPABILITY)
          ) {
            delete sent.gameScene
          }
          if (
            !workerCapabilities.includes(
              ORCHESTRATION_FEDERATION_GAME_EFFORT_PLAN_RUNTIME_CAPABILITY
            )
          ) {
            delete sent.gameEffortPlan
          }
        }
        return (await workerDispatcher.dispatch({
          id: `remote_${method}`,
          authToken: 'run-home-device-token',
          method,
          params: sent,
          orchestrationContractVersion: envelope?.orchestrationContractVersion,
          orchestrationRequestId: envelope?.orchestrationRequestId,
          orchestrationCapability: envelope?.orchestrationCapability
        })) as RuntimeRpcResponse<unknown>
      }
    }
    homeRuntime = new OrcaRuntimeService(null, undefined, {
      orchestrationEnvironmentTransport: transport
    })
    homeRuntime.setOrchestrationDb(homeDb)
    homeDispatcher = new RpcDispatcher({ runtime: homeRuntime, methods: ORCHESTRATION_METHODS })
    vi.spyOn(homeRuntime, 'getWorkerSetupAdmission').mockReturnValue(homeAdmission)
    readLeadScene = vi.spyOn(homeRuntime, 'readCallerGameScene').mockResolvedValue(SCENE)
    vi.spyOn(homeRuntime, 'getTerminalPaneKey').mockImplementation((handle) =>
      handle === 'term_coord' ? 'tab_coord:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' : null
    )
  })

  afterEach(() => {
    homeRuntime.stopOrchestrationFederationRelay()
    homeDb.close()
    workerDb.close()
    vi.restoreAllMocks()
  })

  function createHomeTask() {
    const run = homeDb.createRun({
      objective: 'Game wave across hosts',
      coordinatorHandle: 'term_coord',
      coordinatorPaneKey: 'tab_coord:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    })
    return homeDb.createTask({ spec: 'Member work', runId: run.id })
  }

  it('advertises the game-member capability on a current build', () => {
    expect(workerRuntime.getStatus().capabilities).toContain(
      ORCHESTRATION_FEDERATION_GAME_MEMBER_RUNTIME_CAPABILITY
    )
  })

  it('keeps the lead scene for a game member on a remote that carries scenes', async () => {
    expect(workerRuntime.getStatus().capabilities).toContain(
      ORCHESTRATION_FEDERATION_GAME_SCENE_RUNTIME_CAPABILITY
    )
    const task = createHomeTask()

    const response = await homeDispatcher.dispatch(startRequest(task.id, { game: true }))

    expect(response).toMatchObject({ ok: true, result: { state: 'ready' } })
    expect(readLeadScene).toHaveBeenCalledWith('term_coord')
    expect(attachParams[0]).toMatchObject({ game: true, gameScene: SCENE })
    expect(workerDb.getGameSceneForWorktree('repo::windows-worktree')).toEqual(SCENE)
  })

  it('starts the game member without the scene on a remote older than scenes', async () => {
    useBuildWithoutScenes()
    const task = createHomeTask()

    const response = await homeDispatcher.dispatch(startRequest(task.id, { game: true }))

    expect(response).toMatchObject({ ok: true, result: { state: 'ready' } })
    expect(attachParams[0]).toMatchObject({ game: true })
    expect(attachParams[0]).not.toHaveProperty('gameScene')
    expect(workerRuntime.createManagedWorktree).toHaveBeenCalledWith(
      expect.objectContaining({ orchestrationGameMember: true })
    )
    expect(workerDb.getGameSceneForWorktree('repo::windows-worktree')).toBeNull()
  })

  it('sends no scene for a plain worker', async () => {
    const task = createHomeTask()

    await homeDispatcher.dispatch(startRequest(task.id))

    expect(readLeadScene).not.toHaveBeenCalled()
    expect(attachParams[0]).not.toHaveProperty('gameScene')
    expect(workerDb.getGameSceneForWorktree('repo::windows-worktree')).toBeNull()
  })

  // ORCA-1603: the member's steward reads its plan on its own host, which has no lead store.
  it("keeps the ticket's effort plan on a host that carries plans, for that ticket only", async () => {
    expect(workerRuntime.getStatus().capabilities).toContain(
      ORCHESTRATION_FEDERATION_GAME_EFFORT_PLAN_RUNTIME_CAPABILITY
    )
    const task = createHomeTask()

    const response = await homeDispatcher.dispatch(
      startRequest(task.id, { game: true, gameEffortPlan: PLAN })
    )

    expect(response).toMatchObject({ ok: true, result: { state: 'ready' } })
    expect(attachParams[0]).toMatchObject({ game: true, gameEffortPlan: PLAN })
    expect(workerDb.getGameEffortPlanForWorktree('repo::windows-worktree', 'ORCA-12')).toEqual(
      PLAN.plan
    )
    expect(workerDb.getGameEffortPlanForWorktree('repo::windows-worktree', 'ORCA-13')).toBeNull()
  })

  // ORCA-1603 PR B: a plan the lead writes later reaches the member on its host.
  it("replaces a running remote member's plan on a host that takes pushes, and says so", async () => {
    const response = await homeDispatcher.dispatch(
      startRequest(createHomeTask().id, { game: true, gameEffortPlan: PLAN })
    )
    const { dispatchId } = (response as { result: { dispatchId: string } }).result
    const lead = {
      ticket: 'ORCA-12',
      plan: { source: 'lead' as const, kind: null, phases: PLAN.plan.phases.slice(0, 1) }
    }

    await expect(
      pushFederatedGameEffortPlan(homeRuntime, homeDb.getFederatedDispatch(dispatchId), lead)
    ).resolves.toEqual({ host: 'windows', carried: 'sent' })
    expect(workerDb.getGameEffortPlanForWorktree('repo::windows-worktree', 'ORCA-12')).toEqual(
      lead.plan
    )
    await expect(pushFederatedGameEffortPlan(homeRuntime, undefined, lead)).resolves.toBeNull()
  })

  it('leaves the started plan on a host older than pushes, and names it', async () => {
    workerCapabilities = workerCapabilities.filter(
      (one) => one !== ORCHESTRATION_FEDERATION_GAME_EFFORT_PLAN_PUSH_RUNTIME_CAPABILITY
    )
    const response = await homeDispatcher.dispatch(
      startRequest(createHomeTask().id, { game: true, gameEffortPlan: PLAN })
    )
    const { dispatchId } = (response as { result: { dispatchId: string } }).result
    const lead = { ticket: 'ORCA-12', plan: { ...PLAN.plan, source: 'lead' as const, kind: null } }

    await expect(
      pushFederatedGameEffortPlan(homeRuntime, homeDb.getFederatedDispatch(dispatchId), lead)
    ).resolves.toEqual({ host: 'windows', carried: 'older-host' })
    expect(workerDb.getGameEffortPlanForWorktree('repo::windows-worktree', 'ORCA-12')).toEqual(
      PLAN.plan
    )
  })

  it('starts the game member without its plan on a host older than plans', async () => {
    workerCapabilities = workerCapabilities.filter(
      (capability) => capability !== ORCHESTRATION_FEDERATION_GAME_EFFORT_PLAN_RUNTIME_CAPABILITY
    )
    const response = await homeDispatcher.dispatch(
      startRequest(createHomeTask().id, { game: true, gameEffortPlan: PLAN })
    )
    expect(response).toMatchObject({ ok: true, result: { state: 'ready' } })
    expect(attachParams[0]).toMatchObject({ game: true, gameScene: SCENE })
    expect(attachParams[0]).not.toHaveProperty('gameEffortPlan')
    expect(workerDb.getGameEffortPlanForWorktree('repo::windows-worktree', 'ORCA-12')).toBeNull()
  })

  it('sends no plan for a plain worker', async () => {
    await homeDispatcher.dispatch(startRequest(createHomeTask().id, { gameEffortPlan: PLAN }))
    expect(attachParams[0]).not.toHaveProperty('gameEffortPlan')
  })

  it('refuses a game member for an older remote by name and starts nothing', async () => {
    useOlderWorkerBuild()
    const task = createHomeTask()

    const response = await homeDispatcher.dispatch(
      startRequest(task.id, { game: true, setupAdmission: 'queue' })
    )

    expect(response).toMatchObject({ ok: false, error: { code: 'capability_unsupported' } })
    expect(JSON.stringify(response)).toContain(
      ORCHESTRATION_FEDERATION_GAME_MEMBER_RUNTIME_CAPABILITY
    )
    expect(attachParams).toHaveLength(0)
    expect(homeDb.getDispatchContext(task.id)).toBeFalsy()
    expect(workerRuntime.createManagedWorktree).not.toHaveBeenCalled()
  })

  it('starts a game member on a capable remote and forwards setup admission', async () => {
    const task = createHomeTask()

    const response = await homeDispatcher.dispatch(
      startRequest(task.id, { game: true, setupAdmission: 'queue' })
    )

    expect(response).toMatchObject({ ok: true, result: { state: 'ready' } })
    expect(attachParams[0]).toMatchObject({ game: true, setupAdmission: 'queue' })
    expect(workerRuntime.createManagedWorktree).toHaveBeenCalledWith(
      expect.objectContaining({ orchestrationGameMember: true })
    )
  })

  it("carries a member's MCP grant to a host that applies it (ORCA-1669)", async () => {
    const response = await homeDispatcher.dispatch(
      startRequest(createHomeTask().id, { game: true, mcpGrant: ['plane'] })
    )

    expect(response).toMatchObject({ ok: true, result: { state: 'ready' } })
    expect(attachParams[0]).toMatchObject({ game: true, mcpGrant: ['plane'] })
    expect(workerRuntime.createManagedWorktree).toHaveBeenCalledWith(
      expect.objectContaining({ orchestrationGameMember: true, memberMcpGrant: ['plane'] })
    )
  })

  it('refuses an MCP grant for a host older than grants, rather than start it on every server', async () => {
    workerCapabilities = workerCapabilities.filter(
      (capability) => capability !== GAME_MEMBER_MCP_GRANT_RUNTIME_CAPABILITY
    )
    const task = createHomeTask()

    const response = await homeDispatcher.dispatch(
      startRequest(task.id, { game: true, mcpGrant: [] })
    )

    expect(response).toMatchObject({ ok: false, error: { code: 'capability_unsupported' } })
    expect(JSON.stringify(response)).toContain(GAME_MEMBER_MCP_GRANT_RUNTIME_CAPABILITY)
    expect(attachParams).toHaveLength(0)
    expect(workerRuntime.createManagedWorktree).not.toHaveBeenCalled()
  })

  it("carries a member's no-push permission to a host that applies it (ORCA-1670)", async () => {
    const response = await homeDispatcher.dispatch(
      startRequest(createHomeTask().id, { game: true, memberPermission: 'no-push' })
    )

    expect(response).toMatchObject({ ok: true, result: { state: 'ready' } })
    expect(attachParams[0]).toMatchObject({ game: true, memberPermission: 'no-push' })
    expect(workerRuntime.createManagedWorktree).toHaveBeenCalledWith(
      expect.objectContaining({ orchestrationGameMember: true, memberPermission: 'no-push' })
    )
  })

  it('refuses no-push for a host older than it, rather than start a member able to push', async () => {
    workerCapabilities = workerCapabilities.filter(
      (capability) => capability !== GAME_MEMBER_PERMISSION_RUNTIME_CAPABILITY
    )

    const response = await homeDispatcher.dispatch(
      startRequest(createHomeTask().id, { game: true, memberPermission: 'no-push' })
    )

    expect(response).toMatchObject({ ok: false, error: { code: 'capability_unsupported' } })
    expect(JSON.stringify(response)).toContain(GAME_MEMBER_PERMISSION_RUNTIME_CAPABILITY)
    expect(attachParams).toHaveLength(0)
    expect(workerRuntime.createManagedWorktree).not.toHaveBeenCalled()
  })

  // ORCA-1543: the host's own Claude settings named a deleted script, failing every member Bash call.
  it('reports once, back at the home, a hook script missing from the settings the member loads', async () => {
    const root = mkdtempSync(join(tmpdir(), 'orca-1543-'))
    const project = join(root, 'orca-1543')
    const vault = join(root, 'vault')
    mkdirSync(join(project, '.claude', 'hooks'), { recursive: true })
    mkdirSync(vault)
    writeFileSync(join(project, '.claude', 'hooks', 'guard.py'), '')
    const hook = (command: string) =>
      JSON.stringify({ hooks: { PreToolUse: [{ matcher: 'Bash', hooks: [{ command }] }] } })
    writeFileSync(
      join(vault, 'settings.json'),
      hook('$CLAUDE_PROJECT_DIR/.claude/hooks/pre-release-upstream-check.sh')
    )
    writeFileSync(
      join(project, '.claude', 'settings.json'),
      hook('$CLAUDE_PROJECT_DIR/.claude/hooks/guard.py')
    )
    vi.spyOn(workerRuntime, 'snapshotClaudeTerminalSwitchTarget').mockResolvedValue({
      ok: true,
      ptyId: 'pty_member_1543',
      cwd: project,
      isWsl: false,
      remoteConnectionId: null
    } as never)
    vi.spyOn(workerRuntime, 'getClaudeManagedAuthPath').mockImplementation((id) =>
      id === 'account_host' ? vault : null
    )
    liveInjectedClaudePtyAccounts.set('pty_member_1543', 'account_host')
    try {
      const task = createHomeTask()

      const response = await homeDispatcher.dispatch(
        startRequest(task.id, { game: true, agent: 'claude' })
      )

      expect(response).toMatchObject({ ok: true, result: { state: 'ready' } })
      const effects = (response as { result: { effects: { action?: string }[] } }).result.effects
      expect(effects.filter((one) => one.action === 'hook_script_missing')).toEqual([
        {
          kind: 'agent_config',
          action: 'hook_script_missing',
          id: expect.any(String),
          warning: expect.stringContaining(
            `${project}/.claude/hooks/pre-release-upstream-check.sh is missing`
          )
        }
      ])
    } finally {
      liveInjectedClaudePtyAccounts.delete('pty_member_1543')
      rmSync(root, { recursive: true, force: true })
    }
  })

  it.each([
    ['an older', true],
    ['a current', false]
  ])('starts a plain worker unchanged on %s remote', async (_label, older) => {
    if (older) {
      useOlderWorkerBuild()
    }
    const task = createHomeTask()

    const response = await homeDispatcher.dispatch(startRequest(task.id))

    expect(response).toMatchObject({ ok: true, result: { state: 'ready' } })
    expect(attachParams[0]).not.toHaveProperty('game')
    expect(attachParams[0]).not.toHaveProperty('setupAdmission')
    expect(workerRuntime.createManagedWorktree).toHaveBeenCalledWith(
      expect.not.objectContaining({ orchestrationGameMember: expect.anything() })
    )
  })

  it('marks an exact folder worker as a game member on a capable remote', async () => {
    vi.spyOn(workerRuntime, 'showManagedTerminalWorkspace').mockResolvedValue({
      id: 'folder:remote-workspace'
    } as never)
    const createTerminal = vi.spyOn(workerRuntime, 'createTerminal').mockResolvedValue({
      handle: 'term_windows_worker',
      worktreeId: 'folder:remote-workspace',
      title: 'worker'
    })
    const task = createHomeTask()

    const response = await homeDispatcher.dispatch(
      startRequest(task.id, {
        worktree: 'folder:remote-workspace',
        repo: undefined,
        name: undefined,
        game: true
      })
    )

    expect(response).toMatchObject({ ok: true, result: { state: 'ready' } })
    expect(createTerminal).toHaveBeenCalledWith(
      'id:folder:remote-workspace',
      expect.objectContaining({ orchestrationGameMember: true })
    )
  })

  // Why: the host refuses by design and names itself `local`; the home queues it under the host's name (ORCA-1536).
  it('queues a start the busy remote host refused, naming the host, and starts it once it frees', async () => {
    const holder = await workerAdmission.admit({
      host: 'local',
      taskId: 'task_other',
      label: 'other-member',
      start: () => {}
    })
    if (!holder.admitted) {
      throw new Error('the other member should hold the remote slot')
    }
    const task = createHomeTask()

    const response = await homeDispatcher.dispatch(
      startRequest(task.id, { game: true, setupAdmission: 'queue' })
    )

    expect(response).toMatchObject({
      ok: true,
      result: {
        state: 'queued',
        taskId: task.id,
        server: { name: 'windows' },
        setupQueue: { position: 1, waitingOn: 'windows, busy with other-member' }
      }
    })
    expect(JSON.stringify(response)).not.toContain('local')
    expect(workerRuntime.createManagedWorktree).not.toHaveBeenCalled()
    expect(workerAdmission.queued()).toEqual([])
    // Why no failed Dispatch: nothing started, and a restart must leave a Task the lead can relaunch.
    expect(homeDb.getDispatchContext(task.id)).toBeUndefined()
    expect(homeDb.getTask(task.id)?.status).toBe('ready')
    expect(homeAdmission.queued()).toEqual([
      expect.objectContaining({ host: 'peer:environment_windows', taskId: task.id, position: 1 })
    ])

    const postEvent = vi
      .spyOn(homeRuntime.getGameBoard(), 'postEvent')
      .mockResolvedValue({ posted: true } as never)
    holder.release()

    await vi.waitFor(() =>
      expect(homeDb.getWorkerDispatch(homeDb.getDispatchContext(task.id)?.id ?? '')?.state).toBe(
        'ready'
      )
    )
    expect(homeAdmission.queued()).toEqual([])
    expect(workerRuntime.createManagedWorktree).toHaveBeenCalledTimes(1)
    // Why: a queued start that reached ready is the proof that clears the host's start block (ORCA-1798).
    await vi.waitFor(() =>
      expect(postEvent).toHaveBeenCalledWith(
        expect.objectContaining({ kind: 'claimed', host: 'windows' })
      )
    )
  })

  it('lets the lead cancel a start queued behind a busy remote host', async () => {
    await workerAdmission.admit({
      host: 'local',
      taskId: 'task_other',
      label: 'other-member',
      start: () => {}
    })
    const task = createHomeTask()
    await homeDispatcher.dispatch(startRequest(task.id, { game: true, setupAdmission: 'queue' }))

    expect(homeAdmission.withdraw(task.id)).toMatchObject({ host: 'peer:environment_windows' })
    await new Promise((resolve) => setTimeout(resolve, 20))

    expect(attachParams).toHaveLength(1)
    expect(homeDb.getDispatchContext(task.id)).toBeUndefined()
  })

  it('holds the remote setup slot until the new worktree setup ends', async () => {
    vi.mocked(workerRuntime.createManagedWorktree).mockResolvedValue({
      worktree: { id: 'repo::windows-worktree', repoId: 'repo' },
      startupTerminal: { spawned: true, handle: 'term_windows_worker' },
      setupReceipt: {
        requested: 'run',
        hookFound: true,
        startupPolicy: 'start-immediately',
        state: 'running',
        terminalHandle: 'term_windows_setup'
      }
    } as never)
    let finishSetup: (value: { exitCode: number | null }) => void = () => {}
    const setupDone = vi.spyOn(workerRuntime, 'waitForSetupTerminalCompletion').mockReturnValue(
      new Promise((resolve) => {
        finishSetup = resolve
      })
    )
    const task = createHomeTask()

    const response = await homeDispatcher.dispatch(
      startRequest(task.id, { game: true, setupAdmission: 'queue' })
    )

    expect(response).toMatchObject({ ok: true, result: { state: 'ready' } })
    expect(setupDone).toHaveBeenCalledWith('term_windows_setup')
    expect(workerAdmission.startingTaskIds()).toEqual([task.id])
    finishSetup({ exitCode: 0 })
    await vi.waitFor(() => expect(workerAdmission.startingTaskIds()).toEqual([]))
  })

  it('releases the remote setup slot when the start fails', async () => {
    vi.spyOn(workerRuntime, 'isTerminalRunningAgent').mockResolvedValue(false)
    const task = createHomeTask()

    const response = await homeDispatcher.dispatch(
      startRequest(task.id, { game: true, setupAdmission: 'queue' })
    )

    expect(response).toMatchObject({ ok: true, result: { state: 'failed' } })
    expect(workerAdmission.startingTaskIds()).toEqual([])
  })
})

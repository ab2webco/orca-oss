import { join } from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { OrcaRuntimeService } from './orca-runtime'
import { OrchestrationDb } from './orchestration/db'
import { sqliteOf } from './orchestrator-game-remote-members'
import { OrchestrationError } from './orchestration/orchestration-error'
import type { GameAgent } from '../../shared/orchestrator-game-state'
import {
  emptyGameLeadAlertMemory,
  gameLeadAlertsOf
} from '../../shared/orchestrator-game-lead-alerts'

// A member on imac started in the lead's own repo.
const IMAC_LEAD_REPO = { host: 'imac', environmentId: 'env_imac', repo: null }

const LEAD_PANE = 'tab-1:11111111-1111-4111-8111-111111111111'

const leadRow = {
  paneKey: LEAD_PANE,
  parentPaneKey: null,
  state: 'working' as const,
  agentType: 'claude',
  prompt: '',
  taskTitle: null,
  displayName: null,
  lastAssistantMessage: null,
  toolName: null,
  toolInput: null,
  interrupted: false,
  stateStartedAt: 0,
  updatedAt: 0
}

describe("a lead's game state with a member on a paired host (ORCA-824)", () => {
  const databases: OrchestrationDb[] = []

  afterEach(() => {
    for (const database of databases) {
      database.close()
    }
    databases.length = 0
  })

  function leadWithRemoteMember(): { runtime: OrcaRuntimeService; dispatchId: string } {
    const runtime = new OrcaRuntimeService(null)
    vi.spyOn(runtime, 'getWorktreePs').mockResolvedValue({
      worktrees: [{ worktreeId: 'wt-lead', branch: 'main', displayName: 'lead', agents: [leadRow] }]
    } as never)
    const db = new OrchestrationDb(':memory:')
    databases.push(db)
    runtime.setOrchestrationDb(db)
    const run = db.createRun({
      objective: 'lead',
      coordinatorHandle: 'term_lead',
      coordinatorPaneKey: LEAD_PANE
    })
    const task = db.createTask({ spec: 'gate', taskTitle: 'ORCA-805 gate', runId: run.id })
    const started = db.createStartingWorkerDispatch({
      taskId: task.id,
      startOptions: { on: 'env_imac', serverName: 'imac' },
      federation: {
        environmentId: 'env_imac',
        environmentName: 'imac',
        peerFingerprint: 'fp_imac',
        protocolVersion: 1
      }
    })
    db.updateFederatedDispatchResources({
      dispatchId: started.dispatch.id,
      remoteRuntimeEpoch: 'epoch_imac',
      worktreeId: 'repo::/home/me/orca-805',
      terminalHandle: 'term_on_imac'
    })
    return { runtime, dispatchId: started.dispatch.id }
  }

  it('lists the remote member with its host and the state its host reports', async () => {
    const { runtime, dispatchId } = leadWithRemoteMember()
    runtime.getOrchestrationDb().markWorkerDispatchReady(dispatchId)
    const show = vi.spyOn(runtime, 'callOrchestrationWorkerServer').mockResolvedValue({
      terminal: { branch: 'fabolivark/orca-805', title: '✳ Claude Code', liveness: 'running' }
    })

    const state = await runtime.getOrchestratorGameState({ paneKey: LEAD_PANE })

    expect(show).toHaveBeenCalledWith(
      'env_imac',
      'orchestration.federationShow',
      { dispatchId },
      3_000
    )
    expect(state.agents.filter((agent) => agent.isMember)).toEqual([
      expect.objectContaining({
        paneKey: `remote:${dispatchId}`,
        displayName: 'ORCA-805 gate',
        state: 'idle',
        terminalHandle: 'term_on_imac',
        remote: { host: 'imac', environmentId: 'env_imac', stateKnown: true, repo: null },
        worktree: expect.objectContaining({ branch: 'fabolivark/orca-805' })
      })
    ])
  })

  it("sends the lead's open PRs and cap to the member's host with each read (ORCA-1301)", async () => {
    const { runtime, dispatchId } = leadWithRemoteMember()
    const show = vi.spyOn(runtime, 'callOrchestrationWorkerServer').mockResolvedValue({
      terminal: { branch: 'fabolivark/orca-805', title: '✳ Claude Code', liveness: 'running' }
    })
    const lead = await runtime.getOrchestratorGameState({ paneKey: LEAD_PANE })
    show.mockClear()
    // Why the private step: the review list needs GitHub, so the test hands it a read one.
    const withRemoteGameMembers = Reflect.get(runtime, 'withRemoteGameMembers') as (
      ...args: unknown[]
    ) => Promise<unknown>

    await withRemoteGameMembers.call(
      runtime,
      {
        ...lead,
        agents: lead.agents.filter((agent) => !agent.isMember),
        lead: { ...lead.lead, cap: 6 },
        project: { reviews: { total: 6, url: null, items: [] }, todo: null }
      },
      LEAD_PANE,
      null,
      new Map()
    )

    expect(show).toHaveBeenCalledWith(
      'env_imac',
      'orchestration.federationShow',
      { dispatchId, prCap: { open: 6, cap: 6 } },
      3_000
    )
  })

  it("shows a settled member the host's hooks still see working (ORCA-837)", async () => {
    const { runtime, dispatchId } = leadWithRemoteMember()
    const sqlite = (
      runtime.getOrchestrationDb() as unknown as {
        db: { prepare: (sql: string) => { run: () => void } }
      }
    ).db
    sqlite
      .prepare(
        `UPDATE dispatch_contexts SET status = 'completed', completed_at = '2999-01-01'
         WHERE id = '${dispatchId}'`
      )
      .run()
    vi.spyOn(runtime, 'callOrchestrationWorkerServer').mockResolvedValue({
      terminal: { branch: 'fabolivark/orca-817', title: '✳ Claude Code', liveness: 'running' },
      agent: { state: 'working', agentType: 'claude', updatedAt: 1_000, unknownField: 1 }
    })

    const state = await runtime.getOrchestratorGameState({ paneKey: LEAD_PANE })

    expect(state.agents.find((agent) => agent.isMember)).toMatchObject({
      state: 'working',
      agentType: 'claude',
      lastActivityAt: new Date(1_000).toISOString()
    })
  })

  it('keeps the member when its host is offline, state unknown', async () => {
    const { runtime, dispatchId } = leadWithRemoteMember()
    vi.spyOn(runtime, 'callOrchestrationWorkerServer').mockRejectedValue(
      new Error('environment_unavailable')
    )

    const state = await runtime.getOrchestratorGameState({ paneKey: LEAD_PANE })

    expect(state.agents.filter((agent) => agent.isMember)).toEqual([
      expect.objectContaining({
        paneKey: `remote:${dispatchId}`,
        remote: {
          ...IMAC_LEAD_REPO,
          stateKnown: false,
          readError: 'environment_unavailable'
        }
      })
    ])
  })

  // Why: a call's timeout starts only once the host's queue runs it; a silent host held every read (ORCA-1199).
  it('answers without waiting on a silent host, and skips that host for a while, not the others', async () => {
    const realSetTimeout = globalThis.setTimeout
    const realTurn = (): Promise<void> => new Promise((resolve) => realSetTimeout(resolve, 2))
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    try {
      const { runtime, dispatchId } = leadWithRemoteMember()
      const db = runtime.getOrchestrationDb()
      const run = db.getCurrentRunForPane(LEAD_PANE)!
      const task = db.createTask({ spec: 'docs', taskTitle: 'ORCA-1195 docs', runId: run.id })
      const onM1 = db.createStartingWorkerDispatch({
        taskId: task.id,
        startOptions: { on: 'env_m1', serverName: 'm1' },
        federation: {
          environmentId: 'env_m1',
          environmentName: 'm1',
          peerFingerprint: 'fp_m1',
          protocolVersion: 1
        }
      })
      db.updateFederatedDispatchResources({
        dispatchId: onM1.dispatch.id,
        remoteRuntimeEpoch: 'epoch_m1',
        worktreeId: 'repo::/home/me/orca-1195',
        terminalHandle: 'term_on_m1'
      })
      const show = vi
        .spyOn(runtime, 'callOrchestrationWorkerServer')
        .mockImplementation(async (environmentId) =>
          environmentId === 'env_imac'
            ? new Promise(() => {})
            : { terminal: { branch: 'orca-1195', title: '✳ Claude Code', liveness: 'running' } }
        )
      const hostOf = (state: { agents: GameAgent[] }, id: string) =>
        state.agents.find((agent) => agent.paneKey === `remote:${id}`)?.remote

      const pending = runtime.getOrchestratorGameState({ paneKey: LEAD_PANE })
      let first: Awaited<typeof pending> | null = null
      void pending.then((state) => (first = state))
      // Why real turns between steps: the read also waits on real file I/O (scenes, orca.yaml).
      // Before the gate, a silent host held this read however far the clock ran.
      for (let step = 0; step < 300 && first === null; step += 1) {
        await vi.advanceTimersByTimeAsync(100)
        await realTurn()
      }

      expect(first).not.toBeNull()
      expect(hostOf(first!, dispatchId)).toMatchObject({ host: 'imac', stateKnown: false })
      expect(hostOf(first!, onM1.dispatch.id)).toMatchObject({ host: 'm1', stateKnown: true })

      show.mockClear()
      const second = await runtime.getOrchestratorGameState({ paneKey: LEAD_PANE })

      expect(show.mock.calls.map(([environmentId]) => environmentId)).toEqual(['env_m1'])
      expect(hostOf(second, dispatchId)).toMatchObject({ host: 'imac', stateKnown: false })
      expect(hostOf(second, onM1.dispatch.id)).toMatchObject({ host: 'm1', stateKnown: true })
    } finally {
      vi.useRealTimers()
    }
  })

  // Why: the host answers with no terminal once the member's closed; that is not an offline host (ORCA-854).
  it('marks the member gone, not its host silent, when the host answers without its terminal', async () => {
    const { runtime, dispatchId } = leadWithRemoteMember()
    runtime.getOrchestrationDb().markWorkerDispatchReady(dispatchId)
    const show = vi.spyOn(runtime, 'callOrchestrationWorkerServer')
    show.mockResolvedValueOnce({ terminal: null, observation: { status: 'missing' } })
    const closed = await runtime.getOrchestratorGameState({ paneKey: LEAD_PANE })
    show.mockRejectedValueOnce(
      new OrchestrationError('dispatch_not_found', 'Remote Dispatch was not found.')
    )
    const forgotten = await runtime.getOrchestratorGameState({ paneKey: LEAD_PANE })

    for (const state of [closed, forgotten]) {
      expect(state.agents.find((agent) => agent.isMember)?.remote).toEqual({
        ...IMAC_LEAD_REPO,
        stateKnown: true,
        gone: true
      })
    }
  })

  // Why: the host has no terminal for it until the launch's handshake ends; that is not gone (ORCA-1263).
  it('reads a member still starting on its host as starting, not gone', async () => {
    const { runtime } = leadWithRemoteMember()
    const show = vi.spyOn(runtime, 'callOrchestrationWorkerServer')
    show.mockResolvedValueOnce({ terminal: null, observation: { status: 'unattached' } })
    const state = await runtime.getOrchestratorGameState({ paneKey: LEAD_PANE })

    const member = state.agents.find((agent) => agent.isMember)
    expect(member?.remote).toEqual({
      ...IMAC_LEAD_REPO,
      stateKnown: true,
      starting: true
    })
    expect(member?.state).toBe('working')
  })

  // Why: the host shows the pane before the brief is in, which read idle and raised "idle with no PR" (ORCA-1535).
  it('reads a member whose start has not ended as starting while its pane has no hook or an idle one', async () => {
    const { runtime } = leadWithRemoteMember()
    const show = vi.spyOn(runtime, 'callOrchestrationWorkerServer')
    const pane = { branch: 'fabolivark/orca-805', title: '✳ Claude Code', liveness: 'running' }
    const hook = (state: string) => ({ state, agentType: 'claude', updatedAt: Date.now() })
    const memberOf = async (shown: unknown) => {
      show.mockResolvedValueOnce(shown)
      const state = await runtime.getOrchestratorGameState({ paneKey: LEAD_PANE })
      return { state, member: state.agents.find((agent) => agent.isMember) }
    }

    for (const shown of [{ terminal: pane }, { terminal: pane, agent: hook('idle') }]) {
      const { state, member } = await memberOf(shown)
      expect(member).toMatchObject({ state: 'working', remote: { starting: true } })
      expect(gameLeadAlertsOf(state, emptyGameLeadAlertMemory(), Date.now())).toEqual([])
    }
    const { member: asking } = await memberOf({ terminal: pane, agent: hook('blocked') })
    expect(asking?.state).toBe('waiting')
    expect(asking?.remote?.starting).toBeUndefined()
  })

  // Why: a lead's stop orders sat unread on the home while every send said ok (ORCA-1301).
  it('carries when the oldest lead mail its host has not taken was sent, and drops it once taken', async () => {
    const { runtime, dispatchId } = leadWithRemoteMember()
    const db = runtime.getOrchestrationDb()
    db.markWorkerDispatchReady(dispatchId)
    const relay = db.enqueueFederationRelay({
      dispatchId,
      direction: 'to_worker',
      kind: 'control_message',
      payload: '{}'
    })
    vi.spyOn(runtime, 'callOrchestrationWorkerServer').mockResolvedValue({ terminal: null })
    const pending = await runtime.getOrchestratorGameState({ paneKey: LEAD_PANE })
    expect(pending.agents.find((agent) => agent.isMember)?.remote?.undeliveredSince).toMatch(
      /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\dZ$/
    )

    db.acknowledgeFederationRelay({
      dispatchId,
      direction: 'to_worker',
      throughSequence: relay.sequence
    })
    const taken = await runtime.getOrchestratorGameState({ paneKey: LEAD_PANE })
    expect(taken.agents.find((agent) => agent.isMember)?.remote?.undeliveredSince).toBeUndefined()
  })

  it('lists a member an earlier lead left running on the host, flagged with its ticket done (ORCA-793)', async () => {
    const { runtime } = leadWithRemoteMember()
    const earlierPane = 'tab-0:33333333-3333-4333-8333-333333333333'
    // Why: an earlier lead's members are listed only within the lead's own project (ORCA-848).
    vi.spyOn(
      runtime as unknown as { getResolvedWorktreeMap: () => Promise<Map<string, unknown>> },
      'getResolvedWorktreeMap'
    ).mockResolvedValue(new Map([['wt-lead', { id: 'wt-lead', repoId: 'repo-orca' }]]))
    vi.spyOn(runtime, 'getTerminalWorktreeIdForPaneKey').mockImplementation((paneKey) =>
      paneKey === LEAD_PANE || paneKey === earlierPane ? 'wt-lead' : null
    )
    const db = runtime.getOrchestrationDb()
    const earlier = db.createRun({
      objective: 'earlier lead',
      coordinatorHandle: 'term_gone',
      coordinatorPaneKey: earlierPane
    })
    const task = db.createTask({ spec: 'release', taskTitle: 'ORCA-829 check', runId: earlier.id })
    const started = db.createStartingWorkerDispatch({
      taskId: task.id,
      startOptions: { on: 'env_imac', serverName: 'imac' },
      federation: {
        environmentId: 'env_imac',
        environmentName: 'imac',
        peerFingerprint: 'fp_imac',
        protocolVersion: 1
      }
    })
    db.updateFederatedDispatchResources({
      dispatchId: started.dispatch.id,
      remoteRuntimeEpoch: 'epoch_imac',
      worktreeId: 'repo::/home/me/orca-829',
      terminalHandle: 'term_5c58ff4d'
    })
    const sqlite = (db as unknown as { db: { prepare: (sql: string) => { run: () => void } } }).db
    sqlite.prepare(`UPDATE tasks SET status = 'completed' WHERE id = '${task.id}'`).run()
    sqlite
      .prepare(
        `UPDATE dispatch_contexts SET status = 'completed', completed_at = '2026-10-20 10:00:00'
         WHERE id = '${started.dispatch.id}'`
      )
      .run()
    vi.spyOn(runtime, 'callOrchestrationWorkerServer').mockResolvedValue({
      terminal: { branch: 'fabolivark/orca-829', title: '✳ Claude Code', liveness: 'running' }
    })

    const state = await runtime.getOrchestratorGameState({ paneKey: LEAD_PANE })

    expect(state.agents.filter((agent) => agent.isMember)).toEqual([
      expect.objectContaining({ displayName: 'ORCA-805 gate' }),
      expect.objectContaining({
        paneKey: `remote:${started.dispatch.id}`,
        state: 'done',
        terminalHandle: 'term_5c58ff4d',
        remote: {
          ...IMAC_LEAD_REPO,
          stateKnown: true,
          earlierLead: true,
          ticketDone: true
        }
      })
    ])
  })
})

describe("a lead's earlier-lead remote members stay in its project (ORCA-848)", () => {
  const databases: OrchestrationDb[] = []
  const ORCA_PANE = 'tab-2:22222222-2222-4222-8222-222222222222'
  const CINECO_PANE = 'tab-3:33333333-3333-4333-8333-333333333333'

  afterEach(() => {
    for (const database of databases) {
      database.close()
    }
    databases.length = 0
  })

  // Why the casts: these lookups are private, and real ones need live panes and a worktree scan.
  function leadInOrca(
    livePanes: readonly string[] = [],
    before: (db: OrchestrationDb) => void = () => undefined
  ): {
    runtime: OrcaRuntimeService
    db: OrchestrationDb
  } {
    const runtime = new OrcaRuntimeService(null)
    vi.spyOn(runtime, 'getWorktreePs').mockResolvedValue({
      worktrees: [{ worktreeId: 'wt-lead', branch: 'main', displayName: 'lead', agents: [leadRow] }]
    } as never)
    const internals = runtime as unknown as {
      getResolvedWorktreeMap: () => Promise<Map<string, unknown>>
      getPtyRecordForPaneKey: (paneKey: string) => { connected: boolean } | null
    }
    vi.spyOn(internals, 'getResolvedWorktreeMap').mockResolvedValue(
      new Map([
        ['wt-lead', { id: 'wt-lead', repoId: 'repo-orca' }],
        ['wt-orca-old', { id: 'wt-orca-old', repoId: 'repo-orca' }],
        ['wt-cineco', { id: 'wt-cineco', repoId: 'repo-cineco' }]
      ])
    )
    const worktreeOfPane: Record<string, string> = {
      [LEAD_PANE]: 'wt-lead',
      [ORCA_PANE]: 'wt-orca-old',
      [CINECO_PANE]: 'wt-cineco'
    }
    vi.spyOn(runtime, 'getTerminalWorktreeIdForPaneKey').mockImplementation(
      (paneKey) => worktreeOfPane[paneKey] ?? null
    )
    vi.spyOn(internals, 'getPtyRecordForPaneKey').mockImplementation((paneKey) =>
      livePanes.includes(paneKey) ? { connected: true } : null
    )
    const db = new OrchestrationDb(':memory:')
    databases.push(db)
    runtime.setOrchestrationDb(db)
    before(db)
    db.createRun({
      objective: 'lead',
      coordinatorHandle: 'term_lead',
      coordinatorPaneKey: LEAD_PANE
    })
    vi.spyOn(runtime, 'callOrchestrationWorkerServer').mockResolvedValue({
      terminal: { branch: 'fabolivark/member', title: '✳ Claude Code', liveness: 'running' }
    })
    return { runtime, db }
  }

  function remoteMemberOf(
    db: OrchestrationDb,
    runId: string,
    title: string,
    createdByPaneKey?: string,
    leadWorktreeId?: string
  ): string {
    const task = db.createTask({ spec: title, taskTitle: title, runId, createdByPaneKey })
    const started = db.createStartingWorkerDispatch({
      taskId: task.id,
      startOptions: { on: 'env_imac', serverName: 'imac', leadWorktreeId },
      federation: {
        environmentId: 'env_imac',
        environmentName: 'imac',
        peerFingerprint: 'fp_imac',
        protocolVersion: 1
      }
    })
    db.updateFederatedDispatchResources({
      dispatchId: started.dispatch.id,
      remoteRuntimeEpoch: 'epoch_imac',
      worktreeId: `repo::/home/me/${title.toLowerCase()}`,
      terminalHandle: `term_${title}`
    })
    return started.dispatch.id
  }

  const remoteNames = (agents: readonly GameAgent[]) =>
    agents.filter((agent) => agent.isMember).map((agent) => agent.displayName)

  it("leaves out a member of another project's Run whose lead is gone", async () => {
    const { runtime, db } = leadInOrca()
    const cineco = db.createRun({
      objective: 'cineco lead',
      coordinatorHandle: 'term_cineco_gone',
      coordinatorPaneKey: CINECO_PANE
    })
    remoteMemberOf(db, cineco.id, 'CINE-12')

    const state = await runtime.getOrchestratorGameState({ paneKey: LEAD_PANE })

    expect(remoteNames(state.agents)).toEqual([])
  })

  it('treats a Run whose handle is stale but whose lead pane still runs as live (ORCA-835)', async () => {
    const { runtime, db } = leadInOrca([ORCA_PANE])
    const fenced = db.createRun({
      objective: 'fenced lead',
      coordinatorHandle: 'term_before_restart',
      coordinatorPaneKey: ORCA_PANE
    })
    remoteMemberOf(db, fenced.id, 'ORCA-844')

    const state = await runtime.getOrchestratorGameState({ paneKey: LEAD_PANE })

    expect(remoteNames(state.agents)).toEqual([])
  })

  it("lists an earlier lead's member when the old lead's handle still names its pane but no terminal runs there (ORCA-1766)", async () => {
    const { runtime, db } = leadInOrca()
    const internals = runtime as unknown as {
      getPaneKeyForTerminalHandle: (handle: string) => string | null
    }
    vi.spyOn(internals, 'getPaneKeyForTerminalHandle').mockImplementation((handle) =>
      handle === 'term_before_restart' ? ORCA_PANE : null
    )
    const earlier = db.createRun({
      objective: 'lead whose tab a restart left asleep',
      coordinatorHandle: 'term_before_restart',
      coordinatorPaneKey: ORCA_PANE
    })
    remoteMemberOf(db, earlier.id, 'ORCA-1765')

    const state = await runtime.getOrchestratorGameState({ paneKey: LEAD_PANE })

    expect(remoteNames(state.agents)).toEqual(['ORCA-1765'])
  })

  describe('a fresh lead takes the Run a restart orphaned (ORCA-1766)', () => {
    const FRESH_PANE = 'tab-4:44444444-4444-4444-8444-444444444444'
    type Takeover = {
      takeOverOrphanGameLeadRun: (
        projectKey: string,
        to: { handle: string; paneKey: string }
      ) => Promise<string | null>
      getPaneKeyForTerminalHandle: (handle: string) => string | null
    }

    const takeOver = (internals: Takeover, handle: string, paneKey: string) =>
      internals.takeOverOrphanGameLeadRun('repo:repo-orca', { handle, paneKey })

    function orphanedRun(livePanes: readonly string[] = []) {
      const { runtime, db } = leadInOrca(livePanes)
      const internals = runtime as unknown as Takeover
      vi.spyOn(internals, 'getPaneKeyForTerminalHandle').mockImplementation((handle) =>
        handle === 'term_before_restart' ? ORCA_PANE : null
      )
      const earlier = db.createRun({
        objective: 'lead whose tab a restart left asleep',
        coordinatorHandle: 'term_before_restart',
        coordinatorPaneKey: ORCA_PANE
      })
      remoteMemberOf(db, earlier.id, 'ORCA-1765')
      const cineco = db.createRun({
        objective: 'cineco lead',
        coordinatorHandle: 'term_cineco_gone',
        coordinatorPaneKey: CINECO_PANE
      })
      remoteMemberOf(db, cineco.id, 'CINE-12')
      return { db, internals, earlierRunId: earlier.id }
    }

    it("binds this project's Run whose lead no longer runs, not another project's", async () => {
      const { db, internals, earlierRunId } = orphanedRun()

      await expect(takeOver(internals, 'term_fresh', FRESH_PANE)).resolves.toBe(earlierRunId)
      expect(db.getCurrentRunForPane(FRESH_PANE)?.coordinator_handle).toBe('term_fresh')
    })

    it('leaves a Run whose lead pane still runs', async () => {
      const { db, internals } = orphanedRun([ORCA_PANE])

      await expect(takeOver(internals, 'term_fresh', FRESH_PANE)).resolves.toBeNull()
      expect(db.getCurrentRunForPane(FRESH_PANE)).toBeUndefined()
    })

    it('takes the orphaned Run for a lead pane whose own Run has no member at work', async () => {
      const { db, internals, earlierRunId } = orphanedRun()

      await expect(takeOver(internals, 'term_lead', LEAD_PANE)).resolves.toBe(earlierRunId)
      expect(db.getCurrentRunForPane(LEAD_PANE)?.id).toBe(earlierRunId)
    })

    it("leaves a Run whose dispatches are no longer pending or dispatched, so its members' end is not undone", async () => {
      const { db, internals } = orphanedRun()
      sqliteOf(db).prepare(`UPDATE dispatch_contexts SET status = 'completed'`).run()

      await expect(takeOver(internals, 'term_fresh', FRESH_PANE)).resolves.toBeNull()
      expect(db.getCurrentRunForPane(FRESH_PANE)).toBeUndefined()
    })

    it('keeps the Run of a lead pane whose member waits on a decision gate', async () => {
      const { db, internals } = orphanedRun()
      const own = db.getCurrentRunForPane(LEAD_PANE)?.id as string
      const task = db.createTask({ spec: 'gated', taskTitle: 'ORCA-gated', runId: own })
      db.createDispatchContext(task.id, 'term_gated', LEAD_PANE)
      db.createGate({ taskId: task.id, question: 'Which way?' })

      await expect(takeOver(internals, 'term_lead', LEAD_PANE)).resolves.toBeNull()
      expect(db.getCurrentRunForPane(LEAD_PANE)?.id).toBe(own)
    })

    it('keeps the Run of a lead pane that has a ready task and no dispatch yet', async () => {
      const { db, internals } = orphanedRun()
      const own = db.getCurrentRunForPane(LEAD_PANE)?.id as string
      const task = db.createTask({ spec: 'queued', taskTitle: 'ORCA-queued', runId: own })
      sqliteOf(db).prepare(`UPDATE tasks SET status = 'ready' WHERE id = ?`).run(task.id)

      await expect(takeOver(internals, 'term_lead', LEAD_PANE)).resolves.toBeNull()
      expect(db.getCurrentRunForPane(LEAD_PANE)?.id).toBe(own)
    })

    const endMembers = (db: OrchestrationDb, state: string, runId?: string) =>
      sqliteOf(db)
        .prepare(
          `UPDATE worker_dispatches SET state = ? WHERE dispatch_id IN
           (SELECT id FROM dispatch_contexts WHERE ? IS NULL OR run_id = ?)`
        )
        .run(state, runId ?? null, runId ?? null)

    it('yields a held Run whose only member was stopped, its task left blocked, to the orphan', async () => {
      const { db, internals, earlierRunId } = orphanedRun()
      const own = db.getCurrentRunForPane(LEAD_PANE)?.id as string
      remoteMemberOf(db, own, 'ORCA-stopped', LEAD_PANE)
      sqliteOf(db).prepare(`UPDATE tasks SET status = 'blocked' WHERE run_id = ?`).run(own)
      endMembers(db, 'stopped', own)

      await expect(takeOver(internals, 'term_lead', LEAD_PANE)).resolves.toBe(earlierRunId)
    })

    it.each(['stopped', 'abandoned', 'failed'])(
      'leaves a Run whose member is %s',
      async (state) => {
        const { db, internals } = orphanedRun()
        endMembers(db, state)

        await expect(takeOver(internals, 'term_fresh', FRESH_PANE)).resolves.toBeNull()
      }
    )

    it('keeps the Run a lead pane coordinates while a member of it works', async () => {
      const { db, internals } = orphanedRun()
      const own = db.getCurrentRunForPane(LEAD_PANE)?.id as string
      remoteMemberOf(db, own, 'ORCA-own', LEAD_PANE)

      await expect(takeOver(internals, 'term_lead', LEAD_PANE)).resolves.toBeNull()
      expect(db.getCurrentRunForPane(LEAD_PANE)?.id).toBe(own)
    })
  })

  it("still lists this project's earlier lead's member once the lead is gone", async () => {
    const { runtime, db } = leadInOrca()
    const earlier = db.createRun({
      objective: 'earlier lead',
      coordinatorHandle: 'term_before_restart',
      coordinatorPaneKey: ORCA_PANE
    })
    remoteMemberOf(db, earlier.id, 'ORCA-829')

    const state = await runtime.getOrchestratorGameState({ paneKey: LEAD_PANE })

    expect(remoteNames(state.agents)).toEqual(['ORCA-829'])
  })

  it("adopts an earlier lead's member by the worktree it launched from once its pane is closed (ORCA-943)", async () => {
    const { runtime, db } = leadInOrca()
    const closedPane = 'tab_closed:55555555-5555-4555-8555-555555555555'
    const closed = db.createRun({
      objective: 'lead closed by a restart',
      coordinatorHandle: 'term_closed',
      coordinatorPaneKey: closedPane
    })
    remoteMemberOf(db, closed.id, 'ORCA-915', closedPane, 'wt-orca-old')
    remoteMemberOf(db, closed.id, 'CINE-40', closedPane, 'wt-cineco')

    const state = await runtime.getOrchestratorGameState({ paneKey: LEAD_PANE })

    expect(remoteNames(state.agents)).toEqual(['ORCA-915'])
  })

  it('places a Run a newer lead unbound by the pane that created its member', async () => {
    const { runtime, db } = leadInOrca([], (home) => {
      const unbound = home.createRun({
        objective: 'earlier lead in this pane',
        coordinatorHandle: 'term_earlier',
        coordinatorPaneKey: LEAD_PANE
      })
      remoteMemberOf(home, unbound.id, 'ORCA-826', LEAD_PANE)
    })
    const cineco = db.createRun({
      objective: 'cineco lead',
      coordinatorHandle: 'term_cineco_old',
      coordinatorPaneKey: CINECO_PANE
    })
    remoteMemberOf(db, cineco.id, 'CINE-12', CINECO_PANE)
    db.createRun({
      objective: 'newer cineco lead',
      coordinatorHandle: 'term_cineco_new',
      coordinatorPaneKey: CINECO_PANE
    })

    const state = await runtime.getOrchestratorGameState({ paneKey: LEAD_PANE })

    expect(remoteNames(state.agents)).toEqual(['ORCA-826'])
  })
})

describe("a host's reading of a federated member's agent (ORCA-837)", () => {
  const hook = (state: 'working' | 'done') => ({
    paneKey: 'tab:817',
    state,
    prompt: '',
    agentType: 'claude',
    connectionId: null,
    receivedAt: 42,
    stateStartedAt: 40
  })

  it("reads the terminal's pane from the hook snapshot and adds a usage limit when stopped", async () => {
    let rows = [hook('working')]
    const runtime = new OrcaRuntimeService(null, undefined, { getAgentStatusSnapshot: () => rows })
    vi.spyOn(runtime, 'getTerminalPaneKey').mockReturnValue('tab:817')
    const limitFor = vi
      .spyOn(
        runtime as unknown as {
          gameMemberLimitFor: (member: { state: string }) => Promise<unknown>
        },
        'gameMemberLimitFor'
      )
      // Why: the real reading never limits a working member.
      .mockImplementation(async ({ state }) => (state === 'working' ? null : { resetsAt: 9 }))

    expect(await runtime.getFederatedMemberAgent('term_817')).toEqual({
      state: 'working',
      agentType: 'claude',
      updatedAt: 42,
      stateStartedAt: 40
    })
    rows = [hook('done')]
    expect(await runtime.getFederatedMemberAgent('term_817')).toEqual({
      state: 'done',
      agentType: 'claude',
      updatedAt: 42,
      stateStartedAt: 40,
      limit: { resetsAt: 9 }
    })
    expect(limitFor).toHaveBeenCalledWith(
      expect.objectContaining({ paneKey: 'tab:817', state: 'done', account: null })
    )
  })

  it('relays the email of the account its pane runs on, and weighs its limit by it (ORCA-798)', async () => {
    const runtime = new OrcaRuntimeService(null, undefined, {
      getAgentStatusSnapshot: () => [hook('done')]
    })
    vi.spyOn(runtime, 'getTerminalPaneKey').mockReturnValue('tab:817')
    const account = { provider: 'claude', id: 'imac-ana', email: 'ana@koombea.com' }
    vi.spyOn(
      runtime as unknown as { gameMemberAccountFor: () => unknown },
      'gameMemberAccountFor'
    ).mockReturnValue(account)
    const limitFor = vi
      .spyOn(
        runtime as unknown as { gameMemberLimitFor: () => Promise<unknown> },
        'gameMemberLimitFor'
      )
      .mockResolvedValue(null)

    const agent = await runtime.getFederatedMemberAgent('term_817')

    expect(agent?.account).toEqual({ provider: 'claude', email: 'ana@koombea.com' })
    expect(JSON.stringify(agent)).not.toContain('imac-ana')
    expect(limitFor).toHaveBeenCalledWith(expect.objectContaining({ account }))
  })
  // Why (ORCA-907): `game move` said "already runs on" the spawn record while the process ran elsewhere.
  it('relays the account its running Claude reported, until a switch rebinds the pane', async () => {
    const runtime = new OrcaRuntimeService(null, undefined, {
      getAgentStatusSnapshot: () => [hook('done')]
    })
    const seams = runtime as unknown as {
      getTerminalHandleForPaneKey: () => string | null
      getTerminalWorktreeIdForPaneKey: () => string | null
      resolveClaudeAccountPtyRecordForHandle: () => { ptyId: string }
      gameMemberLimitFor: () => Promise<unknown>
    }
    vi.spyOn(runtime, 'getTerminalPaneKey').mockReturnValue('tab:817')
    vi.spyOn(seams, 'getTerminalHandleForPaneKey').mockReturnValue('term_817')
    vi.spyOn(seams, 'getTerminalWorktreeIdForPaneKey').mockReturnValue(null)
    vi.spyOn(seams, 'resolveClaudeAccountPtyRecordForHandle').mockReturnValue({ ptyId: 'pty-817' })
    vi.spyOn(seams, 'gameMemberLimitFor').mockResolvedValue(null)
    let bound = 'imac-ana'
    vi.spyOn(runtime, 'getManagedPtyAccountOwner').mockImplementation(() => ({
      known: true,
      accountId: bound,
      customEndpoint: false
    }))
    const roster = ['ana', 'bo', 'cy'].map((name) => ({
      id: `imac-${name}`,
      email: `${name}@koombea.com`
    }))
    runtime.setAccountServices({
      claudeAccounts: { listAccounts: () => ({ accounts: roster, activeAccountId: null }) },
      codexAccounts: { listAccounts: () => ({ accounts: [], activeAccountId: null }) },
      rateLimits: { getState: () => ({}) }
    } as never)
    const root = join('/data', 'claude-accounts')

    runtime.noteClaudePaneStatusLine(
      {
        configDir: join(root, 'imac-bo', 'auth'),
        fiveHour: null,
        sevenDay: { used_percentage: 5 },
        paneKey: 'tab:817'
      },
      root
    )

    expect((await runtime.getFederatedMemberAgent('term_817'))?.account?.email).toBe(
      'bo@koombea.com'
    )
    bound = 'imac-cy'
    expect((await runtime.getFederatedMemberAgent('term_817'))?.account?.email).toBe(
      'cy@koombea.com'
    )
  })
})

// Why: a federated `auto` must skip an account the host's own member stopped on (ORCA-891).
describe("a host's own agents on its managed accounts (ORCA-891)", () => {
  it('lists each agent on an account with the limit it stopped on, and none on no account', async () => {
    const hook = (paneKey: string) => ({
      paneKey,
      state: 'done' as const,
      prompt: '',
      agentType: 'claude',
      connectionId: null,
      receivedAt: 42,
      stateStartedAt: 40
    })
    const runtime = new OrcaRuntimeService(null, undefined, {
      getAgentStatusSnapshot: () => [hook('tab:1'), hook('tab:2')]
    })
    const account = { provider: 'claude', id: 'imac-ops', email: 'ops@netsat.co' }
    vi.spyOn(
      runtime as unknown as { gameMemberAccountFor: (member: { paneKey: string }) => unknown },
      'gameMemberAccountFor'
    ).mockImplementation(({ paneKey }) => (paneKey === 'tab:1' ? account : null))
    vi.spyOn(
      runtime as unknown as { gameMemberLimitFor: () => Promise<unknown> },
      'gameMemberLimitFor'
    ).mockResolvedValue({ resetsAt: 9 })

    expect(await runtime.gameAgentsOnAccounts()).toEqual([
      expect.objectContaining({
        paneKey: 'tab:1',
        isMember: true,
        isLeader: false,
        account,
        limit: { resetsAt: 9 }
      })
    ])
  })
})

describe('the member name pool with a member on a paired host (ORCA-794)', () => {
  it("skips the name a remote member's home task holds", async () => {
    const runtime = new OrcaRuntimeService(null)
    vi.spyOn(runtime, 'getWorktreePs').mockResolvedValue({ worktrees: [] } as never)
    const db = new OrchestrationDb(':memory:')
    runtime.setOrchestrationDb(db)
    const run = db.createRun({
      objective: 'lead',
      coordinatorHandle: 'term_lead',
      coordinatorPaneKey: LEAD_PANE
    })
    const task = db.createTask({ spec: 'gate', taskTitle: 'Arthur · ORCA-805 gate', runId: run.id })
    db.createStartingWorkerDispatch({
      taskId: task.id,
      startOptions: { on: 'env_imac', serverName: 'imac' },
      federation: {
        environmentId: 'env_imac',
        environmentName: 'imac',
        peerFingerprint: 'fp_imac',
        protocolVersion: 1
      }
    })

    const reserved = await runtime.reserveGameMemberName({
      ticket: 'ORCA-806',
      roster: ['Arthur', 'Merlin'],
      locale: 'en',
      taken: []
    })

    expect(reserved).toEqual({ name: 'Merlin' })
    db.close()
  })
})

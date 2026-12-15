import { afterEach, describe, expect, it, vi } from 'vitest'
import { OrcaRuntimeService } from './orca-runtime'
import { OrchestrationDb } from './orchestration/db'
import { OrchestrationError } from './orchestration/orchestration-error'
import type { GameAgent } from '../../shared/orchestrator-game-state'
import {
  emptyGameLeadAlertMemory,
  gameLeadAlertsOf
} from '../../shared/orchestrator-game-lead-alerts'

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

const pane = (branch: string) => ({
  terminal: { branch, title: '✳ Claude Code', liveness: 'running' }
})

// Why (ORCA-1741): the lead watch said "m1 does not answer" while every m1 pane read fine.
describe('one failed member read on a paired host that answers', () => {
  const databases: OrchestrationDb[] = []

  afterEach(() => {
    vi.useRealTimers()
    for (const database of databases) {
      database.close()
    }
    databases.length = 0
  })

  function leadWithTwoMembersOnM1(): {
    runtime: OrcaRuntimeService
    failing: string
    answering: string
  } {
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
    const start = (title: string): string => {
      const task = db.createTask({ spec: title, taskTitle: title, runId: run.id })
      const started = db.createStartingWorkerDispatch({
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
        dispatchId: started.dispatch.id,
        remoteRuntimeEpoch: 'epoch_m1',
        worktreeId: `repo::/home/me/${title}`,
        terminalHandle: `term_${title}`
      })
      db.markWorkerDispatchReady(started.dispatch.id)
      return started.dispatch.id
    }
    return { runtime, failing: start('ORCA-1741'), answering: start('ORCA-1742') }
  }

  const memberOf = (state: { agents: GameAgent[] }, dispatchId: string) =>
    state.agents.find((agent) => agent.paneKey === `remote:${dispatchId}`)

  const linesOf = (state: Parameters<typeof gameLeadAlertsOf>[0]) =>
    gameLeadAlertsOf(state, emptyGameLeadAlertMemory(), Date.now()).map((one) => one.line)

  it('names the failed read and its error, not a silent host, when the host answers another read', async () => {
    const { runtime, failing, answering } = leadWithTwoMembersOnM1()
    vi.spyOn(runtime, 'callOrchestrationWorkerServer').mockImplementation(
      async (_environmentId, _method, params) => {
        if ((params as { dispatchId: string }).dispatchId === failing) {
          throw new OrchestrationError('internal_error', 'database is locked')
        }
        return pane('orca-1742')
      }
    )

    const state = await runtime.getOrchestratorGameState({ paneKey: LEAD_PANE })

    expect(memberOf(state, answering)?.remote).toMatchObject({ host: 'm1', stateKnown: true })
    expect(memberOf(state, failing)?.remote).toMatchObject({
      host: 'm1',
      stateKnown: false,
      hostAnswered: true,
      readError: 'internal_error: database is locked'
    })
    const lines = linesOf(state)
    expect(lines.join('\n')).not.toContain('does not answer')
    expect(lines).toContainEqual(
      expect.stringMatching(
        /^ORCA-1741 m1 answered.*federationShow.*internal_error: database is locked/
      )
    )
  })

  it("does not skip the host's other members after one member's read timed out", async () => {
    const realSetTimeout = globalThis.setTimeout
    const realTurn = (): Promise<void> => new Promise((resolve) => realSetTimeout(resolve, 2))
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    const { runtime, failing, answering } = leadWithTwoMembersOnM1()
    const show = vi
      .spyOn(runtime, 'callOrchestrationWorkerServer')
      .mockImplementation(async (_environmentId, _method, params) =>
        (params as { dispatchId: string }).dispatchId === failing
          ? new Promise(() => {})
          : pane('orca-1742')
      )
    const settle = async <T>(read: Promise<T>): Promise<T> => {
      let done: { value: T } | null = null
      void read.then((value) => (done = { value }))
      for (let step = 0; step < 300 && done === null; step += 1) {
        await vi.advanceTimersByTimeAsync(100)
        await realTurn()
      }
      expect(done).not.toBeNull()
      return done!.value
    }

    const first = await settle(runtime.getOrchestratorGameState({ paneKey: LEAD_PANE }))
    show.mockClear()
    const second = await settle(runtime.getOrchestratorGameState({ paneKey: LEAD_PANE }))

    expect(show).toHaveBeenCalledTimes(2)
    for (const state of [first, second]) {
      expect(memberOf(state, answering)?.remote).toMatchObject({ stateKnown: true })
      expect(memberOf(state, failing)?.remote).toMatchObject({
        stateKnown: false,
        hostAnswered: true,
        readError: expect.stringMatching(/no answer/)
      })
      expect(linesOf(state).join('\n')).not.toContain('does not answer')
    }
  })

  it('still says the host does not answer when every read of it failed, and names the read', async () => {
    const { runtime, failing } = leadWithTwoMembersOnM1()
    vi.spyOn(runtime, 'callOrchestrationWorkerServer').mockRejectedValue(
      new OrchestrationError('environment_unavailable', 'm1 is offline')
    )

    const state = await runtime.getOrchestratorGameState({ paneKey: LEAD_PANE })

    expect(memberOf(state, failing)?.remote).not.toHaveProperty('hostAnswered')
    expect(linesOf(state)).toContainEqual(
      `ORCA-1741 m1 does not answer (federationShow environment_unavailable: m1 is offline): orca orchestration worker-show --dispatch ${failing}`
    )
  })
})

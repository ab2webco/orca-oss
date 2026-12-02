import { afterEach, describe, expect, it, vi } from 'vitest'
import type { RuntimeTerminalWait } from '../../../../shared/runtime-types'
import type {
  AgentPromptSubmitProbe,
  AgentPromptSubmitState
} from '../../agent-prompt-submit-probe'
import { OrcaRuntimeService } from '../../orca-runtime'
import { OrchestrationDb } from '../../orchestration/db'
import { DISPATCH_SUBMIT_RETRY_AFTER_MS } from '../../orchestration/dispatch-submit-retry'
import { ORCHESTRATION_METHODS } from './orchestration'

const HANDLE = 'term_remote_worker'

function createRemoteRuntime(db: OrchestrationDb): OrcaRuntimeService {
  const runtime = new OrcaRuntimeService()
  runtime.setOrchestrationDb(db)
  vi.spyOn(runtime, 'validateOrchestrationAgentLauncher').mockImplementation(() => {})
  vi.spyOn(runtime, 'showManagedTerminalWorkspace').mockResolvedValue({
    id: 'folder:remote-workspace'
  } as never)
  vi.spyOn(runtime, 'createTerminal').mockResolvedValue({
    handle: HANDLE,
    worktreeId: 'folder:remote-workspace',
    title: 'worker'
  })
  vi.spyOn(runtime, 'getTerminalPaneKey').mockReturnValue('tab_remote:leaf_remote')
  vi.spyOn(runtime, 'getTerminalProcessIncarnation').mockReturnValue('runtime_test:pty:1')
  vi.spyOn(runtime, 'getTerminalOrchestrationCliCommand').mockReturnValue('orca')
  vi.spyOn(runtime, 'waitForAgentComposerReady').mockResolvedValue({
    ready: true,
    proven: true,
    state: 'ready',
    signal: null,
    waitedMs: 0
  })
  const idle: RuntimeTerminalWait = {
    handle: HANDLE,
    condition: 'tui-idle',
    satisfied: true,
    status: 'running',
    exitCode: null
  }
  vi.spyOn(runtime, 'waitForTerminal').mockResolvedValue(idle)
  vi.spyOn(runtime, 'isTerminalStartupCommandWithheld').mockReturnValue(false)
  vi.spyOn(runtime, 'isTerminalRunningAgent').mockResolvedValue(true)
  vi.spyOn(runtime, 'sendTerminalAgentPrompt').mockResolvedValue({
    handle: HANDLE,
    accepted: true,
    bytesWritten: 1
  })
  return runtime
}

async function attach(runtime: OrcaRuntimeService): Promise<{ state: string }> {
  const method = ORCHESTRATION_METHODS.find(
    (candidate) => candidate.name === 'orchestration.federationAttachStart'
  )
  if (!method) {
    throw new Error('federationAttachStart method is not registered')
  }
  return (await method.handler(
    method.params!.parse({
      dispatchId: 'ctx_remote',
      taskId: 'task_remote',
      taskSpec: 'remote worker',
      protocolVersion: 3,
      worktree: 'folder:remote-workspace',
      agent: 'claude'
    }),
    {
      runtime,
      orchestrationMutation: {
        callerFingerprint: 'home_peer',
        requestId: 'request_remote',
        method: 'orchestration.federationAttachStart',
        payloadHash: 'remote_payload'
      }
    }
  )) as { state: string }
}

function stuckSubmit(): AgentPromptSubmitProbe & { pressEnter: ReturnType<typeof vi.fn> } {
  let state: AgentPromptSubmitState = 'awaiting-turn'
  return {
    state: () => state,
    pressEnter: vi.fn(async () => {
      state = 'turn-seen'
      return true
    })
  }
}

// Why: m1 and orca-contabo members sat with their brief unsent until the lead pressed Enter by hand,
// because the paired-host start never ran the Enter retry a local start runs (ORCA-754).
describe('federated worker start presses Enter on a brief the agent never took (ORCA-1504)', () => {
  let db: OrchestrationDb | undefined

  afterEach(() => {
    db?.close()
    vi.useRealTimers()
    vi.restoreAllMocks()
  })

  it('presses Enter again when no turn followed the remote submit', async () => {
    db = new OrchestrationDb(':memory:')
    const runtime = createRemoteRuntime(db)
    const submit = stuckSubmit()
    vi.spyOn(runtime, 'sendTerminalAgentPromptObservingTurn').mockResolvedValue({
      send: { handle: HANDLE, accepted: true, bytesWritten: 1 },
      turnAcceptance: Promise.resolve({ accepted: false, evidence: null, waitedMs: 5_000 }),
      submit
    })

    vi.useFakeTimers()
    const result = await attach(runtime)
    expect(result.state).toBe('ready')
    await vi.advanceTimersByTimeAsync(DISPATCH_SUBMIT_RETRY_AFTER_MS)

    expect(submit.pressEnter).toHaveBeenCalledTimes(1)
  })

  it('leaves a remote submit alone once the agent took the turn', async () => {
    db = new OrchestrationDb(':memory:')
    const runtime = createRemoteRuntime(db)
    const submit = stuckSubmit()
    vi.spyOn(runtime, 'sendTerminalAgentPromptObservingTurn').mockResolvedValue({
      send: { handle: HANDLE, accepted: true, bytesWritten: 1 },
      turnAcceptance: Promise.resolve({
        accepted: true,
        evidence: 'interrupt-affordance',
        waitedMs: 300
      }),
      submit
    })

    vi.useFakeTimers()
    await attach(runtime)
    await vi.advanceTimersByTimeAsync(DISPATCH_SUBMIT_RETRY_AFTER_MS * 4)

    expect(submit.pressEnter).not.toHaveBeenCalled()
  })
})

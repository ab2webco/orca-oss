import { describe, expect, it, vi } from 'vitest'
import { getDefaultWorkspaceSession } from '../../shared/constants'
import { OrcaRuntimeService } from '../runtime/orca-runtime'
import { recoverLegacyWorkerTerminalsForRendererStartup } from './legacy-worker-renderer-recovery'

vi.mock('electron', () => ({ BrowserWindow: { fromId: () => null } }))

function createRuntimeWithSlowController(): OrcaRuntimeService {
  const session = getDefaultWorkspaceSession()
  const runtime = new OrcaRuntimeService(
    {
      getRepos: () => [],
      getAllWorktreeMeta: () => ({}),
      getSettings: () => ({}),
      getWorkspaceSession: () => session
    } as never,
    undefined,
    { canRecoverPersistentLocalPtys: () => true }
  )
  runtime.setPtyController({
    write: () => true,
    kill: () => true,
    getForegroundProcess: async () => null,
    listProcesses: async () => {
      await new Promise((resolve) => setTimeout(resolve, 5))
      return []
    }
  })
  return runtime
}

describe('legacy worker renderer recovery against the runtime', () => {
  it('runs the pre- and post-reconnect passes without superseding a liveness inventory', async () => {
    const runtime = createRuntimeWithSlowController()
    let settledPasses = 0
    const reconcile = async () => {
      try {
        await runtime.refreshRestoredOrchestrationAuthority()
      } finally {
        settledPasses += 1
      }
    }
    const onDeferredRecoveryError = vi.fn()
    const recover = () =>
      recoverLegacyWorkerTerminalsForRendererStartup({
        firstWindowStartupServicesReady: Promise.resolve(),
        managedWslCliStartupBarrierReady: Promise.resolve(),
        localPtyProviderStartupReady: Promise.resolve(),
        reconcile,
        onDeferredRecoveryError
      })

    // The renderer calls this once before and once after reconnecting persisted terminals.
    await recover()
    await recover()
    await vi.waitFor(() => expect(settledPasses).toBe(4))

    expect(onDeferredRecoveryError).not.toHaveBeenCalled()
  })
})

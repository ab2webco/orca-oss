import { describe, expect, it, vi } from 'vitest'
import { RpcDispatcher } from '../dispatcher'
import type { RpcRequest } from '../core'
import type { OrcaRuntimeService } from '../../orca-runtime'
import { SESSION_TAB_METHODS } from './session-tabs'

function makeRequest(method: string, params?: unknown): RpcRequest {
  return { id: 'req-1', authToken: 'tok', method, params }
}

describe('session.tabs.createTerminal managed account', () => {
  it('forwards the phone-chosen managed account to the runtime (ORCA-1592)', async () => {
    const runtime = {
      getRuntimeId: () => 'test-runtime',
      createMobileSessionTerminal: vi.fn().mockResolvedValue({
        tab: { type: 'terminal', id: 'tab-1::leaf-1' },
        publicationEpoch: 'epoch-1',
        snapshotVersion: 1
      })
    } as unknown as OrcaRuntimeService
    const dispatcher = new RpcDispatcher({ runtime, methods: SESSION_TAB_METHODS })

    await dispatcher.dispatchStreaming(
      makeRequest('session.tabs.createTerminal', {
        worktree: 'id:wt-1',
        agent: 'claude-agent-teams',
        claudeAccountId: 'scloud'
      }),
      () => {},
      { clientKind: 'runtime', pairedDeviceId: 'device-a' }
    )

    expect(runtime.createMobileSessionTerminal).toHaveBeenCalledWith(
      'id:wt-1',
      expect.objectContaining({ agent: 'claude-agent-teams', claudeAccountId: 'scloud' })
    )
  })
})

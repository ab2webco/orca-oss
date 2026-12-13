import { describe, expect, it, vi } from 'vitest'
import {
  cancelRuntimeEnvironmentSubscriptionFromPreload,
  subscribeRuntimeEnvironmentFromPreload
} from './runtime-environment-subscriptions'

function createIpc(invoke: (channel: string, args?: unknown) => Promise<unknown>) {
  return { invoke: vi.fn(invoke), send: vi.fn(), on: vi.fn(), removeListener: vi.fn() }
}

const callbacks = { onResponse: vi.fn() }

describe('runtime environment subscriptions with a caller-chosen id', () => {
  it("subscribes under the caller's id, so the caller can cancel before the reply", async () => {
    const ipc = createIpc(async (_channel, args) => ({
      subscriptionId: (args as { subscriptionId: string }).subscriptionId,
      requestId: 'req-1'
    }))
    const createId = vi.fn(() => 'generated')

    await subscribeRuntimeEnvironmentFromPreload(
      ipc,
      { subscriptionId: 'caller-1', selector: 'desk', method: 'files.read' },
      callbacks,
      createId
    )

    expect(createId).not.toHaveBeenCalled()
    expect(ipc.invoke).toHaveBeenCalledWith(
      'runtimeEnvironments:subscribe',
      expect.objectContaining({ subscriptionId: 'caller-1' })
    )
  })

  it('refuses a second subscribe under an id still in use, leaving the first routed', async () => {
    let answer: (value: unknown) => void = () => {}
    const ipc = createIpc(
      () =>
        new Promise((resolve) => {
          answer = resolve
        })
    )
    const first = subscribeRuntimeEnvironmentFromPreload(
      ipc,
      { subscriptionId: 'caller-2', selector: 'desk', method: 'files.read' },
      callbacks
    )

    await expect(
      subscribeRuntimeEnvironmentFromPreload(
        ipc,
        { subscriptionId: 'caller-2', selector: 'desk', method: 'files.read' },
        { onResponse: vi.fn() }
      )
    ).rejects.toThrow('Runtime environment subscription id already exists')
    expect(ipc.invoke).toHaveBeenCalledTimes(1)
    answer({ subscriptionId: 'caller-2', requestId: 'req-2' })
    await expect(first).resolves.toBeDefined()
    expect(ipc.removeListener).not.toHaveBeenCalled()
  })

  it('cancels through main, which closes a pending or open subscription', async () => {
    const ipc = createIpc(async () => ({ unsubscribed: true }))
    await expect(
      cancelRuntimeEnvironmentSubscriptionFromPreload(ipc, 'caller-3')
    ).resolves.toBeUndefined()
    expect(ipc.invoke).toHaveBeenCalledWith('runtimeEnvironments:unsubscribe', {
      subscriptionId: 'caller-3'
    })
  })
})

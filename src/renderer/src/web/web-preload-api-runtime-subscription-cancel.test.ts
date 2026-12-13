import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  installBrowserGlobals,
  writeStoredRuntimeEnvironment
} from './web-preload-api-test-harness'

type Handle = { unsubscribe: () => void; sendBinary: () => void }

// Each subscribe waits until the test opens it, so a cancel can land while it is pending.
function mockPendingSubscriptions(): {
  open: () => Promise<void>
  unsubscribes: ReturnType<typeof vi.fn>
} {
  const unsubscribes = vi.fn()
  const waiting: ((handle: Handle) => void)[] = []
  vi.doMock('./web-runtime-client', () => ({
    WebRuntimeClient: class {
      subscribe(): Promise<Handle> {
        return new Promise((resolve) => waiting.push(resolve))
      }

      close(): void {}
    }
  }))
  return {
    open: async () => {
      await vi.waitFor(() => expect(waiting.length).toBeGreaterThan(0))
      waiting.shift()?.({ unsubscribe: unsubscribes, sendBinary: vi.fn() })
    },
    unsubscribes
  }
}

async function installApi() {
  const globals = installBrowserGlobals('Linux')
  writeStoredRuntimeEnvironment(globals.storage, 'web-server-a')
  const { installWebPreloadApi } = await import('./web-preload-api')
  installWebPreloadApi()
  return globals
}

describe('web runtime environment subscription cancel', () => {
  beforeEach(() => {
    vi.resetModules()
  })

  afterEach(() => {
    vi.unstubAllGlobals()
    vi.doUnmock('./web-runtime-client')
  })

  it('closes a subscribe cancelled before the server answered', async () => {
    const server = mockPendingSubscriptions()
    const api = (await installApi()).window.api.runtimeEnvironments
    const args = { subscriptionId: 'sub-1', selector: 'web-server-a', method: 'files.read' }
    const pending = api.subscribe(args, { onResponse: vi.fn() })
    pending.catch(() => undefined)
    await api.cancelSubscription({ subscriptionId: 'sub-1' })
    await server.open()

    await expect(pending).rejects.toThrow('Runtime environment subscription was cancelled')
    expect(server.unsubscribes).toHaveBeenCalledOnce()
    // The id is free again after the cancelled subscribe.
    const again = api.subscribe(args, { onResponse: vi.fn() })
    await server.open()
    await expect(again).resolves.toBeDefined()
  })

  it('closes an open subscription by its id, and refuses a duplicate id meanwhile', async () => {
    const server = mockPendingSubscriptions()
    const api = (await installApi()).window.api.runtimeEnvironments
    const args = { subscriptionId: 'sub-2', selector: 'web-server-a', method: 'files.read' }
    const opened = api.subscribe(args, { onResponse: vi.fn() })
    await server.open()
    await opened

    await expect(api.subscribe(args, { onResponse: vi.fn() })).rejects.toThrow(
      'Runtime environment subscription id already exists'
    )
    await api.cancelSubscription({ subscriptionId: 'sub-2' })
    expect(server.unsubscribes).toHaveBeenCalledOnce()
  })
})

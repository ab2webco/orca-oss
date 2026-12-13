import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const {
  handleMock,
  onMock,
  removeHandlerMock,
  removeAllListenersMock,
  getPathMock,
  sendRemoteRuntimeRequestMock,
  subscribeRemoteRuntimeRequestMock,
  sendRemoteRuntimeConnectionRequestMock,
  sendRemoteRuntimeSharedControlRequestMock,
  subscribeRemoteRuntimeSharedControlRequestMock,
  getRemoteRuntimeSharedControlDiagnosticsMock,
  reconnectRemoteRuntimeSharedControlConnectionMock,
  retryRemoteRuntimeSharedControlConnectionsNowMock,
  closeRemoteRuntimeRequestConnectionMock
} = vi.hoisted(() => ({
  handleMock: vi.fn(),
  onMock: vi.fn(),
  removeHandlerMock: vi.fn(),
  removeAllListenersMock: vi.fn(),
  getPathMock: vi.fn(),
  sendRemoteRuntimeRequestMock: vi.fn(),
  subscribeRemoteRuntimeRequestMock: vi.fn(),
  sendRemoteRuntimeConnectionRequestMock: vi.fn(),
  sendRemoteRuntimeSharedControlRequestMock: vi.fn(),
  subscribeRemoteRuntimeSharedControlRequestMock: vi.fn(),
  getRemoteRuntimeSharedControlDiagnosticsMock: vi.fn(),
  reconnectRemoteRuntimeSharedControlConnectionMock: vi.fn(),
  retryRemoteRuntimeSharedControlConnectionsNowMock: vi.fn(),
  closeRemoteRuntimeRequestConnectionMock: vi.fn()
}))

vi.mock('electron', () => ({
  app: { getPath: getPathMock },
  ipcMain: {
    handle: handleMock,
    on: onMock,
    removeHandler: removeHandlerMock,
    removeAllListeners: removeAllListenersMock
  }
}))

vi.mock('../../shared/remote-runtime-client', () => ({
  sendRemoteRuntimeRequest: sendRemoteRuntimeRequestMock,
  subscribeRemoteRuntimeRequest: subscribeRemoteRuntimeRequestMock
}))

vi.mock('./runtime-environment-request-connections', () => ({
  sendRemoteRuntimeConnectionRequest: sendRemoteRuntimeConnectionRequestMock,
  sendRemoteRuntimeSharedControlRequest: sendRemoteRuntimeSharedControlRequestMock,
  subscribeRemoteRuntimeSharedControlRequest: subscribeRemoteRuntimeSharedControlRequestMock,
  getRemoteRuntimeSharedControlDiagnostics: getRemoteRuntimeSharedControlDiagnosticsMock,
  reconnectRemoteRuntimeSharedControlConnection: reconnectRemoteRuntimeSharedControlConnectionMock,
  retryRemoteRuntimeSharedControlConnectionsNow: retryRemoteRuntimeSharedControlConnectionsNowMock,
  closeRemoteRuntimeRequestConnection: closeRemoteRuntimeRequestConnectionMock
}))

import { registerRuntimeEnvironmentHandlers } from './runtime-environments'
import { channelHandlerLookup, pairingCode } from './runtime-environments-ipc-test-harness'

const handler = channelHandlerLookup(handleMock)

describe('runtime environment call options and pending cancel', () => {
  let userDataPath: string
  let activeRuntimeEnvironmentId: string | null
  let store: {
    getSettings: () => { activeRuntimeEnvironmentId: string | null }
    updateSettings: ReturnType<typeof vi.fn>
  }

  beforeEach(() => {
    userDataPath = mkdtempSync(join(tmpdir(), 'orca-runtime-env-ipc-'))
    activeRuntimeEnvironmentId = null
    store = {
      getSettings: () => ({ activeRuntimeEnvironmentId }),
      updateSettings: vi.fn((updates: { activeRuntimeEnvironmentId: string | null }) => {
        activeRuntimeEnvironmentId = updates.activeRuntimeEnvironmentId
      })
    }
    getPathMock.mockReset()
    getPathMock.mockReturnValue(userDataPath)
    handleMock.mockReset()
    onMock.mockReset()
    removeHandlerMock.mockReset()
    removeAllListenersMock.mockReset()
    sendRemoteRuntimeRequestMock.mockReset()
    subscribeRemoteRuntimeRequestMock.mockReset()
    sendRemoteRuntimeConnectionRequestMock.mockReset()
    sendRemoteRuntimeSharedControlRequestMock.mockReset()
    subscribeRemoteRuntimeSharedControlRequestMock.mockReset()
    getRemoteRuntimeSharedControlDiagnosticsMock.mockReset()
    getRemoteRuntimeSharedControlDiagnosticsMock.mockReturnValue(null)
    reconnectRemoteRuntimeSharedControlConnectionMock.mockReset()
    retryRemoteRuntimeSharedControlConnectionsNowMock.mockReset()
    closeRemoteRuntimeRequestConnectionMock.mockReset()
  })

  afterEach(() => {
    rmSync(userDataPath, { recursive: true, force: true })
  })

  type SubscribeArgs = {
    selector: string
    method: string
    subscriptionId?: string
    expectedEnvironmentRuntimeId?: string
  }

  function sender(id: number) {
    return { id, isDestroyed: () => false, send: vi.fn(), once: vi.fn(), removeListener: vi.fn() }
  }

  async function addDesk(): Promise<void> {
    registerRuntimeEnvironmentHandlers(store as never)
    await handler<{ name: string; pairingCode: string }, unknown>(
      'runtimeEnvironments:addFromPairingCode'
    )(null, { name: 'desk', pairingCode: pairingCode() })
  }

  function deferredSubscription(close: () => void) {
    let open: () => void = () => {}
    subscribeRemoteRuntimeRequestMock.mockImplementation(
      () =>
        new Promise((resolve) => {
          open = () => resolve({ requestId: 'stream-1', close, sendBinary: vi.fn() })
        })
    )
    return () => open()
  }

  it('cancels a subscribe the host has not answered yet, closing it once it opens', async () => {
    await addDesk()
    const close = vi.fn()
    const open = deferredSubscription(close)
    const subscribe = handler<SubscribeArgs, unknown>('runtimeEnvironments:subscribe')
    const pending = Promise.resolve(
      subscribe(
        { sender: sender(1) },
        { selector: 'desk', method: 'terminal.subscribe', subscriptionId: 'sub-1' }
      )
    )
    await vi.waitFor(() => expect(subscribeRemoteRuntimeRequestMock).toHaveBeenCalled())
    const unsubscribe = handler<{ subscriptionId: string }, { unsubscribed: boolean }>(
      'runtimeEnvironments:unsubscribe'
    )

    expect(await unsubscribe({ sender: { id: 2 } }, { subscriptionId: 'sub-1' })).toEqual({
      unsubscribed: false
    })
    expect(await unsubscribe({ sender: { id: 1 } }, { subscriptionId: 'sub-1' })).toEqual({
      unsubscribed: true
    })
    open()
    await expect(pending).rejects.toThrow('Runtime environment subscription was cancelled')
    expect(close).toHaveBeenCalledTimes(1)
    // The id is free again: nothing of the cancelled subscribe stays retained.
    expect(await unsubscribe({ sender: { id: 1 } }, { subscriptionId: 'sub-1' })).toEqual({
      unsubscribed: false
    })
  })

  it('opens normally when only another window asked to cancel', async () => {
    await addDesk()
    const close = vi.fn()
    const open = deferredSubscription(close)
    const pending = Promise.resolve(
      handler<SubscribeArgs, { subscriptionId: string }>('runtimeEnvironments:subscribe')(
        { sender: sender(1) },
        { selector: 'desk', method: 'terminal.subscribe', subscriptionId: 'sub-2' }
      )
    )
    await vi.waitFor(() => expect(subscribeRemoteRuntimeRequestMock).toHaveBeenCalled())
    await handler<{ subscriptionId: string }, unknown>('runtimeEnvironments:unsubscribe')(
      { sender: { id: 2 } },
      { subscriptionId: 'sub-2' }
    )
    open()
    await expect(pending).resolves.toMatchObject({ subscriptionId: 'sub-2' })
    expect(close).not.toHaveBeenCalled()
  })

  it('refuses a subscribe pinned to a runtime the pairing no longer reaches', async () => {
    await addDesk()
    await expect(
      Promise.resolve(
        handler<SubscribeArgs, unknown>('runtimeEnvironments:subscribe')(
          { sender: sender(1) },
          {
            selector: 'desk',
            method: 'terminal.subscribe',
            expectedEnvironmentRuntimeId: 'runtime-replaced'
          }
        )
      )
    ).rejects.toThrow('Runtime environment identity changed')
    expect(subscribeRemoteRuntimeRequestMock).not.toHaveBeenCalled()
  })

  it('answers a call pinned to a replaced runtime without sending it', async () => {
    await addDesk()
    const response = await handler<
      SubscribeArgs & { params?: unknown },
      { ok: boolean; error?: { code: string } }
    >('runtimeEnvironments:call')(null, {
      selector: 'desk',
      method: 'files.writeBase64Chunk',
      expectedEnvironmentRuntimeId: 'runtime-replaced'
    })
    expect(response).toMatchObject({ ok: false, error: { code: 'runtime_environment_changed' } })
    expect(sendRemoteRuntimeRequestMock).not.toHaveBeenCalled()
    expect(sendRemoteRuntimeConnectionRequestMock).not.toHaveBeenCalled()
    expect(sendRemoteRuntimeSharedControlRequestMock).not.toHaveBeenCalled()
  })
})

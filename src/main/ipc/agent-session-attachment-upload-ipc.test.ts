import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { handle, callRuntimeEnvironment } = vi.hoisted(() => ({
  handle: vi.fn(),
  callRuntimeEnvironment: vi.fn()
}))

vi.mock('electron', () => ({ app: { getPath: () => '/user-data' }, ipcMain: { handle } }))
vi.mock('../../shared/runtime-environment-store', () => ({
  resolveEnvironment: (_path: string, selector: string) => ({ id: `resolved-${selector}` })
}))
vi.mock('./runtime-environment-connectivity-handlers', () => ({
  isRuntimeEnvironmentManuallyDisconnected: () => false
}))
vi.mock('./runtime-environment-transport-routing', () => ({ callRuntimeEnvironment }))

const { registerAgentSessionAttachmentUploadHandlers } =
  await import('./agent-session-attachment-upload-ipc')

function sender(id: number) {
  return { id, isDestroyed: () => false, send: vi.fn() }
}

function handler(channel: string) {
  return handle.mock.calls.find(([name]) => name === channel)![1]
}

const ok = (result: unknown) => ({ id: 'c', ok: true, result, _meta: {} })

describe.skipIf(process.platform === 'win32')('chat attachment upload IPC', () => {
  let dir: string
  let file: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'orca-attach-ipc-'))
    file = join(dir, 'a.txt')
    writeFileSync(file, 'abc')
    handle.mockReset()
    callRuntimeEnvironment.mockReset()
    callRuntimeEnvironment.mockImplementation(async (_u, _e, method: string) =>
      method === 'agentSessionAttachment.uploadStart'
        ? ok({ uploadId: 'up-1' })
        : method === 'agentSessionAttachment.uploadCommit'
          ? ok({ path: '/store/a.txt', name: 'a.txt', byteLength: 3 })
          : ok({})
    )
    registerAgentSessionAttachmentUploadHandlers()
  })
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  const target = {
    environmentId: 'desk',
    sessionId: 'chat-1',
    expectedEnvironmentPairingRevision: 3,
    expectedEnvironmentRuntimeId: 'runtime-1'
  }

  it("uploads to the chat's host, pinned to its pairing and runtime, and reports progress", async () => {
    const window = sender(1)
    const result = await handler('fs:uploadPathsToAgentSessionAttachments')(
      { sender: window },
      { ...target, paths: [file], requestId: 'req-1' }
    )

    expect(result.uploaded).toEqual([{ sourcePath: file, path: '/store/a.txt', sourceIndex: 0 }])
    expect(callRuntimeEnvironment).toHaveBeenCalledWith(
      '/user-data',
      'resolved-desk',
      'agentSessionAttachment.uploadStart',
      { sessionId: 'chat-1', name: 'a.txt', byteLength: 3 },
      30_000,
      3,
      undefined,
      { expectedEnvironmentRuntimeId: 'runtime-1' }
    )
    expect(window.send).toHaveBeenCalledWith('agentSessionAttachment:uploadProgress', {
      requestId: 'req-1',
      sourcePath: file,
      sentBytes: 3,
      totalBytes: 3
    })
  })

  function heldUpload(window: ReturnType<typeof sender>) {
    let release!: () => void
    const held = new Promise<void>((resolve) => {
      release = resolve
    })
    callRuntimeEnvironment.mockImplementationOnce(async () => {
      await held
      return ok({ uploadId: 'up-1' })
    })
    const pending = handler('fs:uploadPathsToAgentSessionAttachments')(
      { sender: window },
      { ...target, paths: [file], requestId: 'req-1' }
    )
    return { pending, release }
  }

  it("ignores another window's abort for the same request id", async () => {
    const { pending, release } = heldUpload(sender(1))
    await Promise.resolve()
    handler('fs:abortAgentSessionAttachmentUpload')({ sender: sender(2) }, { requestId: 'req-1' })
    release()
    await expect(pending).resolves.toMatchObject({ uploaded: [{ path: '/store/a.txt' }] })
  })

  it('cancels the upload for the window that started it, freeing it on the host', async () => {
    const window = sender(1)
    const { pending, release } = heldUpload(window)
    await Promise.resolve()
    handler('fs:abortAgentSessionAttachmentUpload')({ sender: window }, { requestId: 'req-1' })
    release()

    await expect(pending).rejects.toThrow('Upload cancelled.')
    expect(callRuntimeEnvironment.mock.calls.map((call) => call[2])).toEqual([
      'agentSessionAttachment.uploadStart',
      'agentSessionAttachment.uploadAbort'
    ])
  })
})

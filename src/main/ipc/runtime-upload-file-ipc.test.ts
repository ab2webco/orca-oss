import { mkdtempSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { handle, callRuntimeEnvironment, disconnected } = vi.hoisted(() => ({
  handle: vi.fn(),
  callRuntimeEnvironment: vi.fn(),
  disconnected: new Set<string>()
}))

vi.mock('electron', () => ({ app: { getPath: () => '/user-data' }, ipcMain: { handle } }))
vi.mock('../../shared/runtime-environment-store', () => ({
  resolveEnvironment: (_path: string, selector: string) => ({ id: `resolved-${selector}` })
}))
vi.mock('./runtime-environment-connectivity-handlers', () => ({
  isRuntimeEnvironmentManuallyDisconnected: (id: string) => disconnected.has(id)
}))
vi.mock('./runtime-environment-transport-routing', () => ({ callRuntimeEnvironment }))

const { registerRuntimeUploadFileHandler } = await import('./runtime-upload-file-ipc')

describe.skipIf(process.platform === 'win32')('fs:uploadExternalFileToRuntime', () => {
  let dir: string
  let file: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'orca-upload-ipc-'))
    file = join(dir, 'a.txt')
    writeFileSync(file, 'bytes')
    handle.mockReset()
    callRuntimeEnvironment.mockReset()
    callRuntimeEnvironment.mockResolvedValue({ id: 'c', ok: true, result: {}, _meta: {} })
    disconnected.clear()
    registerRuntimeUploadFileHandler()
  })
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  function upload(sender = { isDestroyed: () => false }) {
    const stat = statSync(file)
    const handler = handle.mock.calls.find(
      ([channel]) => channel === 'fs:uploadExternalFileToRuntime'
    )![1]
    return handler(
      { sender },
      {
        environmentId: 'desk',
        sourceRootPath: file,
        entryRelativePath: '',
        expected: {
          byteLength: stat.size,
          inode: stat.ino,
          deviceId: stat.dev,
          modifiedAtMs: stat.mtimeMs
        },
        worktree: 'id:wt',
        relativePath: '.orca/tmp/a.txt',
        expectedEnvironmentPairingRevision: 7,
        expectedEnvironmentRuntimeId: 'runtime-1'
      }
    )
  }

  it("streams to the resolved host, pinned to the window's pairing and runtime", async () => {
    await expect(upload()).resolves.toEqual({ byteLength: 5 })
    expect(callRuntimeEnvironment).toHaveBeenCalledWith(
      '/user-data',
      'resolved-desk',
      'files.writeBase64Chunk',
      expect.objectContaining({ worktree: 'id:wt', relativePath: '.orca/tmp/a.txt' }),
      30_000,
      7,
      undefined,
      { expectedEnvironmentRuntimeId: 'runtime-1', wake: true }
    )
  })

  it('stops for a manually disconnected host, and for a closed window', async () => {
    disconnected.add('resolved-desk')
    await expect(upload()).rejects.toThrow('Runtime environment is manually disconnected.')
    disconnected.clear()
    await expect(upload({ isDestroyed: () => true })).rejects.toThrow('Upload cancelled.')
    expect(callRuntimeEnvironment).not.toHaveBeenCalled()
  })
})

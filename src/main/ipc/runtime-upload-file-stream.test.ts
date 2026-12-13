import {
  mkdirSync,
  mkdtempSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync
} from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  RUNTIME_UPLOAD_SLICE_BYTES,
  streamExternalFileToRuntime,
  type RuntimeChunkCall
} from './runtime-upload-file-stream'

function identityOf(path: string) {
  const stat = statSync(path)
  return { byteLength: stat.size, inode: stat.ino, deviceId: stat.dev, modifiedAtMs: stat.mtimeMs }
}

function recorder() {
  const chunks: { contentBase64: string; append: boolean; relativePath: string }[] = []
  const call = vi.fn<RuntimeChunkCall>(async (_method, params) => {
    chunks.push(params as (typeof chunks)[number])
    return { id: 'c', ok: true, result: {}, _meta: { runtimeId: 'r' } } as never
  })
  return { chunks, call }
}

function request(sourceRootPath: string, entryRelativePath: string, expected: object) {
  return {
    environmentId: 'env-1',
    sourceRootPath,
    entryRelativePath,
    expected: expected as ReturnType<typeof identityOf>,
    worktree: 'id:wt',
    relativePath: '.orca/upload-tmp/file'
  }
}

describe.skipIf(process.platform === 'win32')('streamExternalFileToRuntime', () => {
  let dir: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'orca-upload-stream-'))
  })
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  it('sends a large file in slices that reassemble to its bytes, the first one fresh', async () => {
    const file = join(dir, 'big.bin')
    const bytes = Buffer.alloc(RUNTIME_UPLOAD_SLICE_BYTES * 2 + 17, 0)
    for (let i = 0; i < bytes.length; i += 1) {
      bytes[i] = i % 251
    }
    writeFileSync(file, bytes)
    const { chunks, call } = recorder()

    await expect(
      streamExternalFileToRuntime(request(file, '', identityOf(file)), call, () => false)
    ).resolves.toEqual({ byteLength: bytes.length })

    expect(chunks.map((chunk) => chunk.append)).toEqual([false, true, true])
    expect(chunks.every((chunk) => chunk.relativePath === '.orca/upload-tmp/file')).toBe(true)
    const sent = Buffer.concat(chunks.map((chunk) => Buffer.from(chunk.contentBase64, 'base64')))
    expect(sent.equals(bytes)).toBe(true)
  })

  it('sends one empty slice for an empty file, so the destination exists to commit', async () => {
    const file = join(dir, 'empty.txt')
    writeFileSync(file, '')
    const { chunks, call } = recorder()
    await streamExternalFileToRuntime(request(file, '', identityOf(file)), call, () => false)
    expect(chunks).toEqual([expect.objectContaining({ contentBase64: '', append: false })])
  })

  it('refuses a file edited since staging before sending anything', async () => {
    const file = join(dir, 'a.txt')
    writeFileSync(file, 'one')
    const staged = identityOf(file)
    writeFileSync(file, 'two')
    utimesSync(file, new Date(), new Date(Date.now() + 5_000))
    const { call } = recorder()

    await expect(
      streamExternalFileToRuntime(request(file, '', staged), call, () => false)
    ).rejects.toThrow("File changed since it was staged: 'a.txt'")
    expect(call).not.toHaveBeenCalled()
  })

  it('refuses a symlink and an entry that leads out of its dropped folder', async () => {
    const outside = join(dir, 'outside.txt')
    writeFileSync(outside, 'secret')
    const link = join(dir, 'link.txt')
    symlinkSync(outside, link)
    const { call } = recorder()
    await expect(
      streamExternalFileToRuntime(request(link, '', identityOf(outside)), call, () => false)
    ).rejects.toThrow("Symlink not allowed in 'link.txt'")

    const root = join(dir, 'drop')
    mkdirSync(root)
    symlinkSync(dir, join(root, 'up'))
    await expect(
      streamExternalFileToRuntime(
        request(root, 'up/outside.txt', identityOf(outside)),
        call,
        () => false
      )
    ).rejects.toThrow("Path escaped upload root during upload: 'up/outside.txt'")
    expect(call).not.toHaveBeenCalled()
  })

  it("stops when the window is gone, and passes on the host's refusal", async () => {
    const file = join(dir, 'b.txt')
    writeFileSync(file, 'bytes')
    const { call } = recorder()
    await expect(
      streamExternalFileToRuntime(request(file, '', identityOf(file)), call, () => true)
    ).rejects.toThrow('Upload cancelled.')
    expect(call).not.toHaveBeenCalled()

    const refusing = vi.fn<RuntimeChunkCall>(async () => ({
      id: 'c',
      ok: false,
      error: { code: 'ssh_generation_mismatch', message: 'SSH connection changed' },
      _meta: { runtimeId: 'r' }
    }))
    await expect(
      streamExternalFileToRuntime(request(file, '', identityOf(file)), refusing, () => false)
    ).rejects.toThrow('SSH connection changed')
  })
})

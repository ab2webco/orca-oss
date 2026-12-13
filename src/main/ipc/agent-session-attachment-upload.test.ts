import { mkdirSync, mkdtempSync, rmSync, symlinkSync, truncateSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { AGENT_SESSION_ATTACHMENT_CHUNK_BYTES } from '../../shared/agent-session/agent-session-attachments'
import {
  uploadPathsToAgentSessionAttachments,
  type AttachmentStoreCall
} from './agent-session-attachment-upload'

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])

function fakeStore(options: { refuseAppendFor?: string } = {}) {
  const uploads = new Map<string, { name: string; parts: Buffer[] }>()
  const calls: { method: string; params: Record<string, unknown> }[] = []
  let next = 0
  const call = vi.fn<AttachmentStoreCall>(async (method, raw) => {
    const params = raw as Record<string, unknown>
    calls.push({ method, params })
    if (method === 'agentSessionAttachment.uploadStart') {
      const uploadId = `up-${(next += 1)}`
      uploads.set(uploadId, { name: String(params.name), parts: [] })
      return { uploadId }
    }
    const upload = uploads.get(String(params.uploadId))!
    if (method === 'agentSessionAttachment.uploadAppend') {
      if (upload.name === options.refuseAppendFor) {
        throw new Error('attachment store is full')
      }
      upload.parts.push(Buffer.from(String(params.contentBase64), 'base64'))
      return {}
    }
    if (method === 'agentSessionAttachment.uploadCommit') {
      return { path: `/store/${upload.name}`, name: upload.name, byteLength: 0 }
    }
    return {}
  })
  return { call, calls, uploads }
}

describe.skipIf(process.platform === 'win32')('uploadPathsToAgentSessionAttachments', () => {
  let dir: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'orca-attach-'))
  })
  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  it("uploads each file into the chat's store in input order, with its bytes and progress", async () => {
    const big = join(dir, 'big.bin')
    const bytes = Buffer.alloc(AGENT_SESSION_ATTACHMENT_CHUNK_BYTES + 10, 7)
    writeFileSync(big, bytes)
    const small = join(dir, 'notes.md')
    writeFileSync(small, '# hi')
    const store = fakeStore()
    const progress = vi.fn()

    const result = await uploadPathsToAgentSessionAttachments({
      call: store.call,
      sessionId: 'chat-1',
      paths: [big, small],
      isCancelled: () => false,
      onProgress: progress
    })

    expect(result).toEqual({
      uploaded: [
        { sourcePath: big, path: '/store/big.bin', sourceIndex: 0 },
        { sourcePath: small, path: '/store/notes.md', sourceIndex: 1 }
      ],
      skipped: [],
      failed: []
    })
    expect(store.calls[0]).toEqual({
      method: 'agentSessionAttachment.uploadStart',
      params: { sessionId: 'chat-1', name: 'big.bin', byteLength: bytes.length }
    })
    const appended = store.calls.filter((c) => c.method === 'agentSessionAttachment.uploadAppend')
    expect(appended.slice(0, 2).map((c) => c.params.offset)).toEqual([
      0,
      AGENT_SESSION_ATTACHMENT_CHUNK_BYTES
    ])
    expect(Buffer.concat(store.uploads.get('up-1')!.parts).equals(bytes)).toBe(true)
    expect(progress).toHaveBeenCalledWith({
      sourcePath: big,
      sentBytes: 0,
      totalBytes: bytes.length
    })
    expect(progress).toHaveBeenLastCalledWith({ sourcePath: small, sentBytes: 4, totalBytes: 4 })
  })

  it('names an extensionless image by its bytes, as the agent must know its format', async () => {
    const photo = join(dir, 'telegram-photo')
    writeFileSync(photo, PNG)
    const store = fakeStore()
    await uploadPathsToAgentSessionAttachments({
      call: store.call,
      sessionId: 'chat-1',
      paths: [photo],
      isCancelled: () => false
    })
    expect(store.calls[0]?.params.name).toBe('telegram-photo.png')
  })

  it('skips folders, links and missing files, and refuses one over the limit before starting', async () => {
    const folder = join(dir, 'folder')
    mkdirSync(folder)
    const target = join(dir, 'real.txt')
    writeFileSync(target, 'x')
    const link = join(dir, 'link.txt')
    symlinkSync(target, link)
    const huge = join(dir, 'huge.bin')
    writeFileSync(huge, '')
    truncateSync(huge, 51 * 1024 * 1024)
    const store = fakeStore()

    const result = await uploadPathsToAgentSessionAttachments({
      call: store.call,
      sessionId: 'chat-1',
      paths: [folder, link, join(dir, 'gone.txt'), huge],
      isCancelled: () => false
    })

    expect(result.skipped).toEqual([
      { sourcePath: folder, reason: 'unsupported', sourceIndex: 0 },
      { sourcePath: link, reason: 'symlink', sourceIndex: 1 },
      { sourcePath: join(dir, 'gone.txt'), reason: 'missing', sourceIndex: 2 }
    ])
    expect(result.failed).toEqual([
      {
        sourcePath: huge,
        reason: "'huge.bin' is 51 MB, over the 50 MB chat attachment limit",
        sourceIndex: 3
      }
    ])
    expect(store.call).not.toHaveBeenCalled()
  })

  it('aborts a refused upload on the host, reports it, and goes on with the next file', async () => {
    const full = join(dir, 'full.txt')
    writeFileSync(full, 'a')
    const ok = join(dir, 'ok.txt')
    writeFileSync(ok, 'b')
    const store = fakeStore({ refuseAppendFor: 'full.txt' })

    const result = await uploadPathsToAgentSessionAttachments({
      call: store.call,
      sessionId: 'chat-1',
      paths: [full, ok],
      isCancelled: () => false
    })

    expect(result.failed).toEqual([
      { sourcePath: full, reason: 'attachment store is full', sourceIndex: 0 }
    ])
    expect(result.uploaded).toEqual([{ sourcePath: ok, path: '/store/ok.txt', sourceIndex: 1 }])
    expect(store.calls).toContainEqual({
      method: 'agentSessionAttachment.uploadAbort',
      params: { uploadId: 'up-1' }
    })
  })

  it('stops the batch on cancel and frees the started upload on the host', async () => {
    const file = join(dir, 'a.txt')
    writeFileSync(file, 'abc')
    const store = fakeStore()
    let cancelled = false
    store.call.mockImplementationOnce(async () => {
      cancelled = true
      return { uploadId: 'up-x' }
    })

    await expect(
      uploadPathsToAgentSessionAttachments({
        call: store.call,
        sessionId: 'chat-1',
        paths: [file, file],
        isCancelled: () => cancelled
      })
    ).rejects.toThrow('Upload cancelled.')
    expect(store.call).toHaveBeenCalledWith('agentSessionAttachment.uploadAbort', {
      uploadId: 'up-x'
    })
    expect(store.call).toHaveBeenCalledTimes(2)
  })
})

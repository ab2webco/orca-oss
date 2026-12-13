import { mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { Store } from '../persistence'

vi.mock('electron', () => ({ ipcMain: { handle: vi.fn(), removeHandler: vi.fn() } }))
vi.mock('./filesystem-auth', () => ({
  PATH_ACCESS_DENIED_MESSAGE: 'Access denied',
  resolveAuthorizedPath: async () => {
    throw new Error('Access denied')
  }
}))

const { readFileChunkForRenderer } = await import('./file-chunk-read-ipc')
const store = {} as Store
let dir: string
let photo: string

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), 'orca-chunk-'))
  photo = path.join(dir, 'IMG_0001.HEIC')
  await writeFile(photo, 'abcdefghij')
})

afterEach(async () => {
  await rm(dir, { recursive: true, force: true })
})

describe('readFileChunkForRenderer', () => {
  it('reads a page of a photo the person attached from outside every project', async () => {
    await expect(
      readFileChunkForRenderer(
        { filePath: photo, access: { kind: 'user-file' }, offset: 2, length: 4 },
        store
      )
    ).resolves.toEqual({
      contentBase64: Buffer.from('cdef').toString('base64'),
      bytesRead: 4,
      eof: false
    })
    await expect(
      readFileChunkForRenderer(
        { filePath: photo, access: { kind: 'user-file' }, offset: 8, length: 4 },
        store
      )
    ).resolves.toMatchObject({ bytesRead: 2, eof: true })
  })

  it('refuses an outside file without user-file access, a bad range, and SSH', async () => {
    await expect(
      readFileChunkForRenderer({ filePath: photo, offset: 0, length: 4 }, store)
    ).rejects.toThrow('Access denied')
    await expect(
      readFileChunkForRenderer(
        { filePath: photo, access: { kind: 'user-file' }, offset: -1, length: 4 },
        store
      )
    ).rejects.toThrow()
    await expect(
      readFileChunkForRenderer(
        { filePath: photo, connectionId: 'ssh-1', offset: 0, length: 4 },
        store
      )
    ).rejects.toThrow('over SSH')
  })
})

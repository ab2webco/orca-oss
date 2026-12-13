import { mkdtemp, realpath, rm, symlink, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest'
import type { Store } from '../persistence'

vi.mock('./filesystem-auth', () => ({
  PATH_ACCESS_DENIED_MESSAGE: 'Access denied',
  resolveAuthorizedPath: async (target: string) => {
    if (target.startsWith('/repo/')) {
      return target
    }
    throw new Error('Access denied')
  }
}))

const { resolveReadPathForAccess } = await import('./user-named-file-path')
const store = {} as Store

describe.skipIf(process.platform === 'win32')('resolveReadPathForAccess', () => {
  it('keeps project files on the ordinary check', async () => {
    await expect(resolveReadPathForAccess('/repo/a.ts', undefined, store)).resolves.toBe(
      '/repo/a.ts'
    )
  })

  it('reads a file the person dropped from outside every project only with user-file access', async () => {
    await expect(
      resolveReadPathForAccess('/Users/me/Downloads/a.pdf', undefined, store)
    ).rejects.toThrow('Access denied')
    await expect(
      resolveReadPathForAccess('/Users/me/Downloads/a.pdf', { kind: 'chat-image' }, store)
    ).rejects.toThrow('Access denied')
    await expect(
      resolveReadPathForAccess(
        '/Users/me/Downloads/../Downloads/a.pdf',
        { kind: 'user-file' },
        store
      )
    ).resolves.toBe('/Users/me/Downloads/a.pdf')
  })

  it('refuses a relative user-named path, which would anchor to main', async () => {
    await expect(
      resolveReadPathForAccess('Downloads/a.pdf', { kind: 'user-file' }, store)
    ).rejects.toThrow('Access denied')
  })
})

const PNG_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 0])

describe.skipIf(process.platform === 'win32')(
  'resolveReadPathForAccess with chat-image access',
  () => {
    let dir: string

    beforeAll(async () => {
      dir = await realpath(await mkdtemp(join(tmpdir(), 'orca-chat-image-')))
      await writeFile(join(dir, 'paste.png'), PNG_BYTES)
      await writeFile(join(dir, 'telegram-photo'), PNG_BYTES)
      await writeFile(join(dir, 'secret.txt'), 'token=abc')
      await symlink(join(dir, 'secret.txt'), join(dir, 'looks-like.png'))
    })
    afterAll(async () => {
      await rm(dir, { recursive: true, force: true })
    })

    it("reads an image a chat shows from outside every project, Orca's paste folder included", async () => {
      const image = join(dir, 'paste.png')
      await expect(resolveReadPathForAccess(image, { kind: 'chat-image' }, store)).resolves.toBe(
        image
      )
      await expect(resolveReadPathForAccess(image, undefined, store)).rejects.toThrow(
        'Access denied'
      )
    })

    it('takes an extensionless file whose bytes are an image', async () => {
      const photo = join(dir, 'telegram-photo')
      await expect(resolveReadPathForAccess(photo, { kind: 'chat-image' }, store)).resolves.toBe(
        photo
      )
    })

    it('refuses a missing image outside every project exactly as it refuses an existing non-image', async () => {
      for (const path of [join(dir, 'missing.png'), '/Users/me/Downloads/missing.png']) {
        await expect(resolveReadPathForAccess(path, { kind: 'chat-image' }, store)).rejects.toThrow(
          /^Access denied$/
        )
      }
    })

    it('refuses a relative chat-image path, which would anchor to main', async () => {
      await expect(
        resolveReadPathForAccess('paste.png', { kind: 'chat-image' }, store)
      ).rejects.toThrow('Access denied')
    })

    it('refuses a non-image, and an image name that links to one', async () => {
      for (const name of ['secret.txt', 'looks-like.png']) {
        await expect(
          resolveReadPathForAccess(join(dir, name), { kind: 'chat-image' }, store)
        ).rejects.toThrow('Access denied')
      }
    })
  }
)

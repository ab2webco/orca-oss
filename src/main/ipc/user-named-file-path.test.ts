import { describe, expect, it, vi } from 'vitest'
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

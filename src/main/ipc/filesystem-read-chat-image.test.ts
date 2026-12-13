import path from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import {
  handlers,
  store,
  readFileMock,
  statMock,
  resetFilesystemIpcMocks
} from './filesystem-test-harness'
import type * as UserNamedFilePathModule from './user-named-file-path'

const { resolveReadPathMock, mimeBySignatureMock } = vi.hoisted(() => ({
  resolveReadPathMock: vi.fn(),
  mimeBySignatureMock: vi.fn()
}))

vi.mock('electron', async () => (await import('./filesystem-test-harness')).electronMock)
vi.mock('fs/promises', async () => (await import('./filesystem-test-harness')).fsPromisesMock)
vi.mock(
  '../wsl-unc-delete',
  async () => (await import('./filesystem-test-harness')).wslUncDeleteMock
)
vi.mock(
  '../crash-reporting/crash-breadcrumb-store',
  async () => (await import('./filesystem-test-harness')).crashBreadcrumbMock
)
vi.mock(
  '../local-downloaded-folder-promotion',
  async () => (await import('./filesystem-test-harness')).folderPromotionMock
)
vi.mock(
  '../git/status',
  async () => (await import('./filesystem-test-harness')).gitStatusModuleMock
)
vi.mock(
  '../git/check-ignored-paths',
  async () => (await import('./filesystem-test-harness')).gitIgnoredPathsMock
)
vi.mock('../git/worktree', async () => (await import('./filesystem-test-harness')).gitWorktreeMock)
vi.mock(
  '../providers/ssh-filesystem-dispatch',
  async () => (await import('./filesystem-test-harness')).sshFilesystemDispatchMock
)
vi.mock(
  '../providers/ssh-git-dispatch',
  async () => (await import('./filesystem-test-harness')).sshGitDispatchMock
)
vi.mock(
  '../text-generation/commit-message-text-generation',
  async () => (await import('./filesystem-test-harness')).textGenerationModuleMock
)
vi.mock(
  '../text-generation/pull-request-context',
  async () => (await import('./filesystem-test-harness')).pullRequestContextMock
)
vi.mock(
  '../source-control/pull-request-template',
  async () => (await import('./filesystem-test-harness')).pullRequestTemplateMock
)
vi.mock(
  '../source-control/pull-request-linked-issue',
  async () => (await import('./filesystem-test-harness')).pullRequestLinkedIssueMock
)

vi.mock('./user-named-file-path', async (importOriginal) => ({
  ...(await importOriginal<typeof UserNamedFilePathModule>()),
  resolveReadPathForAccess: resolveReadPathMock
}))
vi.mock('./image-mime-by-signature', () => ({ imageMimeTypeBySignature: mimeBySignatureMock }))

import { registerFilesystemHandlers } from './filesystem'

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const PHOTO = path.resolve('/Users/me/Downloads/telegram-photo')

describe('fs:readFile with chat-image access', () => {
  beforeEach(() => {
    resetFilesystemIpcMocks()
    resolveReadPathMock.mockReset().mockImplementation(async (target: string) => target)
    mimeBySignatureMock.mockReset().mockResolvedValue('image/png')
    statMock.mockResolvedValue({ size: PNG.length, isDirectory: () => false, mtimeMs: 1 })
    readFileMock.mockResolvedValue(PNG)
    registerFilesystemHandlers(store as never)
  })

  it('hands the access to the resolver and types an extensionless image by its bytes', async () => {
    const access = { kind: 'chat-image' }
    await expect(handlers.get('fs:readFile')!(null, { filePath: PHOTO, access })).resolves.toEqual({
      content: PNG.toString('base64'),
      isBinary: true,
      isImage: true,
      mimeType: 'image/png'
    })
    expect(resolveReadPathMock).toHaveBeenCalledWith(PHOTO, access, store)
  })

  it('reads an extensionless file without chat-image access as text or binary, never by signature', async () => {
    const result = (await handlers.get('fs:readFile')!(null, { filePath: PHOTO })) as {
      mimeType?: string
    }
    expect(result.mimeType).toBeUndefined()
    expect(mimeBySignatureMock).not.toHaveBeenCalled()
  })

  it('passes on the resolver refusal and reads nothing', async () => {
    resolveReadPathMock.mockRejectedValue(new Error('Access denied'))
    await expect(
      handlers.get('fs:readFile')!(null, { filePath: PHOTO, access: { kind: 'chat-image' } })
    ).rejects.toThrow('Access denied')
    expect(readFileMock).not.toHaveBeenCalled()
  })
})

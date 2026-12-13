import { EventEmitter } from 'node:events'
import type { ChildProcess } from 'node:child_process'
import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  handleMock,
  resolveAuthorizedPathMock,
  checkRgAvailableMock,
  getLocalGitOptionsForRegisteredWorktreeMock,
  searchWithGitGrepMock,
  wslAwareSpawnMock,
  toWindowsWslPathMock,
  listQuickOpenFilesMock
} = vi.hoisted(() => ({
  handleMock: vi.fn(),
  resolveAuthorizedPathMock: vi.fn(),
  checkRgAvailableMock: vi.fn(),
  getLocalGitOptionsForRegisteredWorktreeMock: vi.fn(),
  searchWithGitGrepMock: vi.fn(),
  wslAwareSpawnMock: vi.fn(),
  toWindowsWslPathMock: vi.fn((value: string) => value),
  listQuickOpenFilesMock: vi.fn(async () => ['a.ts'])
}))

const handlers = new Map<string, (event: unknown, args: unknown) => unknown>()

vi.mock('electron', () => ({
  ipcMain: {
    handle: handleMock
  },
  shell: {
    trashItem: vi.fn()
  }
}))

vi.mock('../git/runner', () => ({
  gitExecFileAsync: vi.fn(),
  wslAwareSpawn: wslAwareSpawnMock
}))

vi.mock('../wsl', () => ({
  parseWslPath: vi.fn(() => null),
  toWindowsWslPath: toWindowsWslPathMock
}))

vi.mock('./filesystem-auth', () => ({
  authorizeExternalPath: vi.fn(async (value: string) => value),
  resolveAuthorizedPath: resolveAuthorizedPathMock
}))

vi.mock('./filesystem-path-containment', () => ({
  isENOENT: vi.fn(() => false),
  validateGitRelativeFilePath: vi.fn((value: string) => value)
}))

vi.mock('./registered-worktree-roots-cache', () => ({
  resolveRegisteredWorktreePath: vi.fn(async (value: string) => value)
}))

vi.mock('./filesystem-list-files', () => ({
  listQuickOpenFiles: listQuickOpenFilesMock
}))

vi.mock('./filesystem-mutations', () => ({
  registerFilesystemMutationHandlers: vi.fn()
}))

vi.mock('./filesystem-search-git', () => ({
  searchWithGitGrep: searchWithGitGrepMock
}))

vi.mock('./local-worktree-runtime-options', () => ({
  getLocalGitOptionsForRegisteredWorktree: getLocalGitOptionsForRegisteredWorktreeMock
}))

vi.mock('./markdown-documents', () => ({
  listMarkdownDocuments: vi.fn(),
  markdownDocumentsFromRelativePaths: vi.fn()
}))

vi.mock('./rg-availability', () => ({
  checkRgAvailable: checkRgAvailableMock
}))

import { registerFilesystemHandlers } from './filesystem'

function createMockProcess(): ChildProcess {
  const p = new EventEmitter() as unknown as ChildProcess
  ;(p as unknown as Record<string, unknown>).stdout = new EventEmitter()
  ;(
    (p as unknown as Record<string, unknown>).stdout as EventEmitter & {
      setEncoding: () => void
    }
  ).setEncoding = vi.fn()
  ;(p as unknown as Record<string, unknown>).stderr = new EventEmitter()
  ;(p as unknown as Record<string, unknown>).kill = vi.fn()
  return p
}

// A timeout also settles a search but marks it truncated; a cancel leaves truncated false.
type SearchHandler = (
  event: unknown,
  args: unknown
) => Promise<{ files: unknown[]; truncated: boolean }>

describe('filesystem search cancel by request token', () => {
  beforeEach(() => {
    handlers.clear()
    vi.clearAllMocks()
    handleMock.mockImplementation((channel, handler) => {
      handlers.set(channel, handler)
    })
    resolveAuthorizedPathMock.mockImplementation(async (value: string) => value)
    checkRgAvailableMock.mockResolvedValue(true)
    getLocalGitOptionsForRegisteredWorktreeMock.mockReturnValue({})
    registerFilesystemHandlers({} as never)
  })

  const search = (senderId: number, requestToken?: string) =>
    (handlers.get('fs:search') as SearchHandler)(
      { sender: { id: senderId } },
      { rootPath: '/repo', query: 'ok', requestToken }
    )
  const cancel = (senderId: number, requestToken: string) =>
    handlers.get('fs:cancelSearch')!({ sender: { id: senderId } }, { requestToken })

  it("stops that request's rg and settles once its window cancels it", async () => {
    const child = createMockProcess()
    wslAwareSpawnMock.mockReturnValue(child)
    const pending = search(7, 'search-1')
    let settled = false
    void pending.then(() => (settled = true))
    await vi.waitFor(() => expect(wslAwareSpawnMock).toHaveBeenCalled())
    await new Promise((resolve) => setTimeout(resolve, 20))
    expect(settled).toBe(false)

    cancel(8, 'search-1')
    expect(child.kill).not.toHaveBeenCalled()
    cancel(7, 'search-1')

    await expect(pending).resolves.toMatchObject({ files: [], truncated: false })
    expect(child.kill).toHaveBeenCalled()
    expect(child.listenerCount('close')).toBe(0)
  })

  it('stops a search cancelled while its root was still being resolved', async () => {
    const child = createMockProcess()
    wslAwareSpawnMock.mockReturnValue(child)
    let resolveRoot: (value: string) => void = () => {}
    resolveAuthorizedPathMock.mockImplementation(
      () => new Promise<string>((resolve) => (resolveRoot = resolve))
    )
    const pending = search(7, 'search-2')
    await vi.waitFor(() => expect(resolveAuthorizedPathMock).toHaveBeenCalled())

    cancel(7, 'search-2')
    resolveRoot('/repo')

    await expect(pending).resolves.toMatchObject({ files: [], truncated: false })
    expect(child.kill).toHaveBeenCalled()
  })

  it('passes the quick-open cap to the file listing', async () => {
    await handlers.get('fs:listFiles')!(
      { sender: { id: 7 } },
      { rootPath: '/repo', requestToken: 'list-1', maxResults: 25 }
    )
    expect(listQuickOpenFilesMock).toHaveBeenCalledWith(
      '/repo',
      expect.anything(),
      undefined,
      expect.any(AbortSignal),
      25
    )
  })
})

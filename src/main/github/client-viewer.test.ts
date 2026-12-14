import { beforeEach, describe, expect, it, vi } from 'vitest'

const {
  ghExecFileAsyncMock,
  getOwnerRepoMock,
  getEnterpriseGitHubRepoSlugMock,
  acquireMock,
  releaseMock,
  execFileAsyncMock
} = vi.hoisted(() => ({
  execFileAsyncMock: vi.fn(),
  ghExecFileAsyncMock: vi.fn(),
  getOwnerRepoMock: vi.fn(),
  getEnterpriseGitHubRepoSlugMock: vi.fn(),
  acquireMock: vi.fn(),
  releaseMock: vi.fn()
}))

vi.mock('./gh-utils', () => ({
  execFileAsync: execFileAsyncMock,
  ghExecFileAsync: ghExecFileAsyncMock,
  gitExecFileAsync: vi.fn(),
  getOwnerRepo: getOwnerRepoMock,
  getIssueOwnerRepo: vi.fn(),
  // Why: origin repository resolution calls getOwnerRepoForRemote, not getOwnerRepo.
  getOwnerRepoForRemote: (
    repoPath: string,
    remoteName: string,
    connectionId?: string | null,
    localGitOptions?: unknown
  ) =>
    remoteName === 'origin'
      ? getOwnerRepoMock(repoPath, connectionId, localGitOptions)
      : Promise.resolve(null),
  resolveIssueSource: vi.fn(),
  ghRepoExecOptions: vi.fn((context) =>
    context.connectionId
      ? {}
      : { cwd: context.repoPath, ...(context.wslDistro ? { wslDistro: context.wslDistro } : {}) }
  ),
  githubRepoContext: vi.fn((repoPath, connectionId, localGitOptions) => ({
    repoPath,
    connectionId: connectionId ?? null,
    ...localGitOptions
  })),
  classifyGhError: vi.fn(),
  classifyListIssuesError: vi.fn(),
  acquire: acquireMock,
  release: releaseMock,
  _resetOwnerRepoCache: vi.fn()
}))

vi.mock('./github-enterprise-repository', () => ({
  getEnterpriseGitHubRepoSlug: getEnterpriseGitHubRepoSlugMock,
  isGitHubHostAuthenticated: vi.fn().mockResolvedValue(true)
}))

import { getAuthenticatedViewer } from './client'

// Why: the Team thread shows the person's own GitHub face on their posts (ORCA-1652).
describe('getAuthenticatedViewer', () => {
  beforeEach(() => {
    execFileAsyncMock.mockReset()
    acquireMock.mockResolvedValue(undefined)
  })

  it("reads the signed-in user's login, email and avatar", async () => {
    execFileAsyncMock.mockResolvedValueOnce({
      stdout: JSON.stringify({
        login: 'octocat',
        email: null,
        avatarUrl: 'https://avatars.githubusercontent.com/u/1?v=4'
      })
    })

    await expect(getAuthenticatedViewer()).resolves.toEqual({
      login: 'octocat',
      email: null,
      avatarUrl: 'https://avatars.githubusercontent.com/u/1?v=4'
    })
    expect(execFileAsyncMock.mock.calls[0][1]).toEqual([
      'api',
      'user',
      '--jq',
      '{login: .login, email: .email, avatarUrl: .avatar_url}'
    ])
  })

  it('reads no avatar as null, and no user when gh is not signed in', async () => {
    execFileAsyncMock.mockResolvedValueOnce({ stdout: JSON.stringify({ login: 'octocat' }) })
    await expect(getAuthenticatedViewer()).resolves.toEqual({
      login: 'octocat',
      email: null,
      avatarUrl: null
    })
    execFileAsyncMock.mockRejectedValueOnce(new Error('gh auth login'))
    await expect(getAuthenticatedViewer()).resolves.toBeNull()
  })
})

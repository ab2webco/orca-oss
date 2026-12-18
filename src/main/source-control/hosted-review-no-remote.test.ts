import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { getForgeProviderForRepositoryMock } = vi.hoisted(() => ({
  getForgeProviderForRepositoryMock: vi.fn()
}))

vi.mock('./forge-provider', () => ({
  getForgeProviderForRepository: getForgeProviderForRepositoryMock
}))

import { _resetRepoRemotePresenceCache } from '../git/repo-remote-presence'
import { getHostedReviewForBranch } from './hosted-review'
import { __resetHostedReviewBranchCacheForTests } from './hosted-review-branch-cache'

describe('getHostedReviewForBranch without a remote', () => {
  let repo: string

  beforeEach(() => {
    __resetHostedReviewBranchCacheForTests()
    _resetRepoRemotePresenceCache()
    getForgeProviderForRepositoryMock.mockReset()
    getForgeProviderForRepositoryMock.mockResolvedValue(null)
    repo = mkdtempSync(join(tmpdir(), 'orca-hosted-review-no-remote-'))
    execFileSync('git', ['init', '-q', repo])
  })

  afterEach(() => {
    rmSync(repo, { recursive: true, force: true })
  })

  it('answers no review without asking any provider', async () => {
    expect(await getHostedReviewForBranch({ repoPath: repo, branch: 'feature' })).toBeNull()

    expect(getForgeProviderForRepositoryMock).not.toHaveBeenCalled()
  })

  it('asks the providers once the repo gains a remote', async () => {
    execFileSync('git', ['remote', 'add', 'origin', 'https://gitlab.com/acme/widgets.git'], {
      cwd: repo
    })

    await getHostedReviewForBranch({ repoPath: repo, branch: 'feature' })

    expect(getForgeProviderForRepositoryMock).toHaveBeenCalledTimes(1)
  })
})

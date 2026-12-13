import { describe, expect, it, vi } from 'vitest'
import type { GitBranchCleanupExec } from './git-branch-cleanup'
import { isProtectedCleanupBranch } from './git-protected-branch'

function gitWith(config: Record<string, string>, remoteRefs = ''): GitBranchCleanupExec {
  return vi.fn<GitBranchCleanupExec>(async (argv) => {
    if (argv[0] === 'config') {
      return {
        stdout: Object.entries(config)
          .map(([key, value]) => `${key}\n${value}\0`)
          .join('')
      }
    }
    return { stdout: remoteRefs }
  })
}

describe('isProtectedCleanupBranch', () => {
  it('protects main and master without asking Git', async () => {
    const runGit = gitWith({})
    expect(await isProtectedCleanupBranch(runGit, 'refs/heads/main')).toBe(true)
    expect(await isProtectedCleanupBranch(runGit, 'Master')).toBe(true)
    expect(runGit).not.toHaveBeenCalled()
  })

  it('protects the configured init.defaultBranch', async () => {
    expect(
      await isProtectedCleanupBranch(gitWith({ 'init.defaultbranch': 'trunk' }), 'trunk')
    ).toBe(true)
  })

  it('protects the branch a remote HEAD points at', async () => {
    const refs =
      'refs/remotes/upstream/HEAD\0refs/remotes/upstream/develop\nrefs/remotes/upstream/x\0\n'
    expect(await isProtectedCleanupBranch(gitWith({}, refs), 'develop')).toBe(true)
    expect(await isProtectedCleanupBranch(gitWith({}, refs), 'x')).toBe(false)
  })

  it('protects a branch another branch uses as its base, but not by its own base entry', async () => {
    const config = {
      'branch.Stacked/Child.base': 'refs/heads/feature/parent',
      'branch.feature/parent.base': 'refs/remotes/origin/main'
    }
    expect(await isProtectedCleanupBranch(gitWith(config), 'feature/parent')).toBe(true)
    expect(await isProtectedCleanupBranch(gitWith(config), 'Stacked/Child')).toBe(false)
  })

  it('leaves an ordinary branch unprotected', async () => {
    const config = { 'branch.feature.base': 'refs/remotes/origin/main' }
    const refs = 'refs/remotes/origin/HEAD\0refs/remotes/origin/main\n'
    expect(await isProtectedCleanupBranch(gitWith(config, refs), 'feature')).toBe(false)
  })

  it('keeps the branch when Git cannot answer', async () => {
    const runGit = vi.fn<GitBranchCleanupExec>(async () => {
      throw new Error('fatal: bad config line 3')
    })
    expect(await isProtectedCleanupBranch(runGit, 'feature')).toBe(true)
  })
})

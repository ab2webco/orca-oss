import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, symlinkSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { getGitRepoRoot } from '../../../src/main/git/repo'

// ORCA-786: macOS's default TMPDIR (/var/folders/...) runs through the /var -> /private/var
// symlink, and repos.add stores git's real root, so specs matching repo.path to the seeded path
// only find the repo when seeding hands out the real path too.
describe.skipIf(process.platform === 'win32')('seeded test repo under a symlinked TMPDIR', () => {
  let scratch = ''
  let realTmp = ''
  let linkedTmp = ''

  beforeEach(() => {
    scratch = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'orca-786-')))
    realTmp = path.join(scratch, 'real-tmp')
    linkedTmp = path.join(scratch, 'linked-tmp')
    mkdirSync(realTmp)
    symlinkSync(realTmp, linkedTmp, 'dir')
    vi.stubEnv('TMPDIR', linkedTmp)
    vi.stubEnv('ORCA_E2E_TEST_REPO_PATH_FILE', path.join(scratch, 'repo-path.txt'))
    vi.resetModules()
  })

  afterEach(() => {
    vi.unstubAllEnvs()
    rmSync(scratch, { recursive: true, force: true })
  })

  it('hands out the path repos.add stores, with the secondary worktree beside it', async () => {
    expect(os.tmpdir()).toBe(linkedTmp)
    const { createSeededTestRepo, removeSeededTestRepo } = await import('./seeded-test-repo')

    const repoDir = createSeededTestRepo()

    expect(getGitRepoRoot(repoDir)).toBe(repoDir)
    expect(repoDir.startsWith(`${realTmp}${path.sep}`)).toBe(true)
    const worktreePaths = execFileSync('git', ['worktree', 'list', '--porcelain'], {
      cwd: repoDir,
      encoding: 'utf8'
    })
      .split('\n')
      .filter((line) => line.startsWith('worktree '))
      .map((line) => line.slice('worktree '.length))
    expect(worktreePaths).toHaveLength(2)
    expect(
      worktreePaths.every((worktree) => path.dirname(worktree) === path.dirname(repoDir))
    ).toBe(true)

    removeSeededTestRepo(repoDir)
    expect(readdirSync(realTmp)).toEqual([])
  })
})

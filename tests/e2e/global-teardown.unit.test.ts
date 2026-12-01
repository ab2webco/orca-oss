import { execFileSync } from 'node:child_process'
import { existsSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import globalTeardown from './global-teardown'
import { TEST_REPO_PATH_FILE } from './global-setup'
import { createSeededTestRepo } from './helpers/seeded-test-repo'

let sandbox = ''

beforeEach(() => {
  // Why: a regressed teardown sweeps the temp dir, so keep it off real concurrent E2E runs.
  sandbox = realpathSync(mkdtempSync(path.join(os.tmpdir(), 'orca-e2e-teardown-test-')))
  for (const name of ['TMPDIR', 'TEMP', 'TMP']) {
    vi.stubEnv(name, sandbox)
  }
})

afterEach(() => {
  vi.unstubAllEnvs()
  rmSync(sandbox, { recursive: true, force: true })
  rmSync(TEST_REPO_PATH_FILE, { force: true })
})

function seededWorktrees(repoDir: string): string[] {
  const porcelain = execFileSync('git', ['worktree', 'list', '--porcelain'], {
    cwd: repoDir,
    encoding: 'utf8'
  })
  return porcelain
    .split('\n')
    .filter((line) => line.startsWith('worktree '))
    .map((line) => path.resolve(line.slice('worktree '.length)))
}

function seedRun(): { repo: string; secondary: string } {
  const repo = createSeededTestRepo()
  const secondary = seededWorktrees(repo).find((dir) => dir !== path.resolve(repo))!
  return { repo, secondary }
}

describe('globalTeardown', () => {
  it("removes its own run's seeded repo and worktree but never a concurrent run's", () => {
    const finishing = seedRun()
    const concurrent = seedRun()
    expect(existsSync(concurrent.secondary)).toBe(true)

    writeFileSync(TEST_REPO_PATH_FILE, finishing.repo)
    globalTeardown()

    expect(existsSync(finishing.repo)).toBe(false)
    expect(existsSync(finishing.secondary)).toBe(false)
    expect(existsSync(concurrent.repo)).toBe(true)
    expect(existsSync(concurrent.secondary)).toBe(true)
    expect(seededWorktrees(concurrent.repo)).toHaveLength(2)
  })

  it('leaves no folder of its own run behind, including worktrees a spec added', () => {
    const run = seedRun()
    const specWorktree = path.join(path.dirname(run.repo), 'e2e-test-spec-branch')
    execFileSync('git', ['worktree', 'add', '-b', 'spec-branch', specWorktree], { cwd: run.repo })

    writeFileSync(TEST_REPO_PATH_FILE, run.repo)
    globalTeardown()

    expect(readdirSync(sandbox)).toEqual([])
  })
})

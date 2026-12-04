import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { chmod, mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { execFileSync } from 'node:child_process'
import { readFileSync, realpathSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { delimiter, join } from 'node:path'
import type { Repo } from '../../shared/repo-types'

vi.mock('./worktree-remote', () => ({ notifyWorktreesChanged: vi.fn() }))
vi.mock('./repos', () => ({ notifyReposChanged: vi.fn() }))
vi.mock('./registered-worktree-roots-cache', () => ({
  invalidateAuthorizedRootsCache: vi.fn()
}))
vi.mock('../worktree-root-preparation', () => ({
  prepareLocalWorktreeRootForRepo: vi.fn(async () => {})
}))

import {
  startFolderRepoGitUpgradeWatch,
  stopFolderRepoGitUpgradeWatch
} from './folder-repo-git-upgrade'

const POLL_MS = 25
const GIT_DELAY_S = 1

function makeWindow(): unknown {
  return {
    isDestroyed: () => false,
    isVisible: () => true,
    isMinimized: () => false,
    webContents: { send: vi.fn() }
  }
}

function makeStore(
  repos: Repo[],
  worktreeMeta: Record<string, unknown> = {}
): {
  getRepos: () => Repo[]
  getRepo: (id: string) => Repo | undefined
  updateRepo: ReturnType<typeof vi.fn>
  getAllWorktreeMeta: () => Record<string, unknown>
  getSettings: () => Record<string, never>
} {
  return {
    getAllWorktreeMeta: () => worktreeMeta,
    getRepos: () => repos,
    getRepo: (id) => repos.find((repo) => repo.id === id),
    updateRepo: vi.fn((id: string, updates: Partial<Repo>) => {
      const repo = repos.find((candidate) => candidate.id === id)
      return repo ? Object.assign(repo, updates) : null
    }),
    getSettings: () => ({})
  }
}

function makeFolderRepo(id: string, path: string): Repo {
  return {
    id,
    path,
    displayName: id,
    badgeColor: '#000000',
    addedAt: 0,
    kind: 'folder'
  } as Repo
}

/** Watches the event loop: the longest stretch no 10 ms timer could fire. */
function watchEventLoop(): { stop: () => number } {
  let last = performance.now()
  let longestGapMs = 0
  const timer = setInterval(() => {
    const now = performance.now()
    longestGapMs = Math.max(longestGapMs, now - last)
    last = now
  }, 10)
  return {
    stop: () => {
      clearInterval(timer)
      return Math.round(Math.max(longestGapMs, performance.now() - last))
    }
  }
}

// Why: a fake `git` that sleeps before running the real one makes a blocking probe
// measurable; POSIX shell only, so Windows runs the rest of the suite without it.
describe.skipIf(process.platform === 'win32')(
  'folder repo git upgrade watch with a slow git',
  () => {
    let root: string
    let originalPath: string | undefined
    let gitCalls: string

    beforeEach(async () => {
      root = realpathSync(await mkdtemp(join(tmpdir(), 'folder-repo-upgrade-slow-git-')))
      const realGit = execFileSync('sh', ['-c', 'command -v git'], {
        encoding: 'utf-8'
      }).trim()
      const fakeBin = join(root, 'bin')
      gitCalls = join(root, 'git-calls.log')
      await mkdir(fakeBin)
      await writeFile(
        join(fakeBin, 'git'),
        `#!/bin/sh\necho "$*" >> '${gitCalls}'\nsleep ${GIT_DELAY_S}\nexec '${realGit}' "$@"\n`
      )
      await chmod(join(fakeBin, 'git'), 0o755)
      originalPath = process.env.PATH
      process.env.PATH = `${fakeBin}${delimiter}${originalPath ?? ''}`
    })

    afterEach(async () => {
      stopFolderRepoGitUpgradeWatch()
      process.env.PATH = originalPath
      await rm(root, { recursive: true, force: true })
    })

    async function waitFor(condition: () => boolean, timeoutMs: number): Promise<void> {
      const startedAt = performance.now()
      while (!condition() && performance.now() - startedAt < timeoutMs) {
        await new Promise((resolve) => setTimeout(resolve, POLL_MS))
      }
    }

    function readGitCalls(): string[] {
      try {
        return readFileSync(gitCalls, 'utf-8').split('\n').filter(Boolean)
      } catch {
        return []
      }
    }

    it('keeps the event loop running while git answers the upgrade probe', async () => {
      const repoPath = join(root, 'my-project')
      await mkdir(repoPath)
      execFileSync('git', ['init', '-q', '-b', 'main'], {
        cwd: repoPath,
        stdio: 'ignore'
      })
      const store = makeStore([makeFolderRepo('folder-repo', repoPath)])

      const loop = watchEventLoop()
      startFolderRepoGitUpgradeWatch(store as never, makeWindow() as never, {
        pollIntervalMs: POLL_MS,
        idlePollIntervalMs: POLL_MS * 10
      })
      await waitFor(() => store.updateRepo.mock.calls.length > 0, 20_000)
      const longestGapMs = loop.stop()

      expect(store.updateRepo).toHaveBeenCalledWith('folder-repo', {
        kind: 'git',
        externalWorktreeVisibility: 'hide'
      })
      // Why: each git spawn sleeps a full second; a sync probe stalls every timer for that long.
      expect(
        longestGapMs,
        `event loop stalled ${longestGapMs} ms; git calls: ${readGitCalls().join(' | ')}`
      ).toBeLessThan((GIT_DELAY_S * 1000) / 2)
    }, 30_000)

    it('probes a rejected marker once, and skips ticks rather than queueing probes', async () => {
      const repoPath = join(root, 'stray-marker')
      await mkdir(repoPath)
      await writeFile(join(repoPath, '.git'), 'not a gitdir pointer\n')
      const store = makeStore([makeFolderRepo('folder-repo', repoPath)])

      startFolderRepoGitUpgradeWatch(store as never, makeWindow() as never, {
        pollIntervalMs: POLL_MS,
        idlePollIntervalMs: POLL_MS * 10
      })
      // Why: a probe takes two sleeping spawns (~2 s), about 80 poll intervals at 25 ms.
      await new Promise((resolve) => setTimeout(resolve, GIT_DELAY_S * 1000 * 3))

      expect(store.updateRepo).not.toHaveBeenCalled()
      const revParseCalls = readGitCalls().filter((call) => call.startsWith('rev-parse'))
      expect(revParseCalls).toEqual([
        'rev-parse --is-inside-work-tree',
        'rev-parse --is-bare-repository'
      ])
    }, 30_000)

    it('keeps one probe in flight per marker when the watch restarts mid-probe', async () => {
      const repoPath = join(root, 'stray-marker')
      await mkdir(repoPath)
      await writeFile(join(repoPath, '.git'), 'not a gitdir pointer\n')
      const store = makeStore([makeFolderRepo('folder-repo', repoPath)])
      const options = {
        pollIntervalMs: POLL_MS,
        idlePollIntervalMs: POLL_MS * 10
      }
      const revParseCalls = (): string[] =>
        readGitCalls().filter((call) => call.startsWith('rev-parse'))

      startFolderRepoGitUpgradeWatch(store as never, makeWindow() as never, options)
      await waitFor(() => revParseCalls().length > 0, 10_000)
      stopFolderRepoGitUpgradeWatch()
      startFolderRepoGitUpgradeWatch(store as never, makeWindow() as never, options)
      // Why: 1.5 s lands inside the first probe's second spawn, before it can finish.
      await new Promise((resolve) => setTimeout(resolve, GIT_DELAY_S * 1500))

      expect(revParseCalls()).toEqual([
        'rev-parse --is-inside-work-tree',
        'rev-parse --is-bare-repository'
      ])
    }, 30_000)

    it('does not write the store when the watch stops while git is still answering', async () => {
      const repoPath = join(root, 'my-project')
      await mkdir(repoPath)
      execFileSync('git', ['init', '-q', '-b', 'main'], {
        cwd: repoPath,
        stdio: 'ignore'
      })
      const store = makeStore([makeFolderRepo('folder-repo', repoPath)])

      startFolderRepoGitUpgradeWatch(store as never, makeWindow() as never, {
        pollIntervalMs: POLL_MS,
        idlePollIntervalMs: POLL_MS * 10
      })
      await waitFor(() => readGitCalls().some((call) => call.startsWith('rev-parse')), 10_000)
      stopFolderRepoGitUpgradeWatch()
      // Why: the upgrade probe takes three sleeping spawns; let all of them finish.
      await new Promise((resolve) => setTimeout(resolve, GIT_DELAY_S * 1000 * 4))

      expect(store.updateRepo).not.toHaveBeenCalled()
    }, 30_000)

    it('leaves the repo a folder when a folder workspace is added while git is answering', async () => {
      const repoPath = join(root, 'my-project')
      await mkdir(repoPath)
      execFileSync('git', ['init', '-q', '-b', 'main'], {
        cwd: repoPath,
        stdio: 'ignore'
      })
      const worktreeMeta: Record<string, unknown> = {}
      const repos = [makeFolderRepo('folder-repo', repoPath)]
      const store = makeStore(repos, worktreeMeta)

      startFolderRepoGitUpgradeWatch(store as never, makeWindow() as never, {
        pollIntervalMs: POLL_MS,
        idlePollIntervalMs: POLL_MS * 10
      })
      await waitFor(() => readGitCalls().some((call) => call.startsWith('rev-parse')), 10_000)
      worktreeMeta[`folder-repo::${repoPath}::workspace:11111111-1111-1111-1111-111111111111`] = {
        displayName: 'draft'
      }
      // Why: the upgrade probe takes three sleeping spawns; let all of them finish.
      await new Promise((resolve) => setTimeout(resolve, GIT_DELAY_S * 1000 * 4))

      expect(store.updateRepo).not.toHaveBeenCalled()
      expect(repos[0].kind).toBe('folder')
    }, 30_000)
  }
)

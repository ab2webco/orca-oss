import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { GlobalSettings } from '../../shared/global-settings-types'
import {
  GAME_MEMBER_GIT_TIMEOUT_MS,
  GAME_MEMBER_HEADS_ARGS,
  GAME_MEMBER_REFLOG_ARGS
} from '../../shared/orchestrator-game-member-branches'
import { gitExecFileAsync } from '../git/runner'
import type * as Runner from '../git/runner'
import { validateGitExecArgs } from '../../relay/git-exec-validator'
import { RuntimeGitCommands, type ResolvedRuntimeGitWorktree } from './orca-runtime-git'

const getSshGitProviderMock = vi.hoisted(() => vi.fn())

vi.mock('../providers/ssh-git-dispatch', () => ({
  getSshGitProvider: getSshGitProviderMock
}))

// Why a pass-through spy: the local test runs real git, and only the options it gets are checked.
vi.mock('../git/runner', async (importOriginal) => {
  const actual = await importOriginal<typeof Runner>()
  return { ...actual, gitExecFileAsync: vi.fn(actual.gitExecFileAsync) }
})

const worktreeAt = (at: string) =>
  ({ id: 'wt-1', path: at }) as unknown as ResolvedRuntimeGitWorktree

const commandsFor = (at: string, connectionId?: string) =>
  new RuntimeGitCommands({
    resolveRuntimeGitTarget: async () => ({
      worktree: worktreeAt(at),
      ...(connectionId ? { connectionId } : {})
    }),
    getRuntimeSettings: () => ({}) as GlobalSettings
  })

describe("a member worktree's HEAD reflog (ORCA-1774)", () => {
  const dirs: string[] = []

  afterEach(() => {
    for (const dir of dirs.splice(0)) {
      rmSync(dir, { recursive: true, force: true })
    }
    getSshGitProviderMock.mockReset()
  })

  it('names the local branches a linked worktree left, and none of the main checkout', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'member-reflog-'))
    dirs.push(root)
    const repo = path.join(root, 'repo')
    const member = path.join(root, 'member')
    const git = (cwd: string, ...args: string[]) =>
      execFileSync('git', args, {
        cwd,
        stdio: 'pipe',
        env: {
          ...process.env,
          GIT_AUTHOR_NAME: 't',
          GIT_AUTHOR_EMAIL: 't@x',
          GIT_COMMITTER_NAME: 't',
          GIT_COMMITTER_EMAIL: 't@x'
        }
      })
    execFileSync('git', ['init', '-q', repo])
    // Why not `init -b`: Git 2.25, the baseline, lacks it.
    git(repo, 'symbolic-ref', 'HEAD', 'refs/heads/main')
    git(repo, 'commit', '-q', '--allow-empty', '-m', 'a')
    git(repo, 'worktree', 'add', '-q', '-b', 'ana/cin-12', member)
    git(member, 'commit', '-q', '--allow-empty', '-m', 'b')
    git(member, 'checkout', '-q', '-b', 'ana/cin-12-two', 'main')
    git(member, 'checkout', '-q', '-b', 'ana/cin-12-three')
    git(repo, 'checkout', '-q', '-b', 'lead-only')
    // Why: git records these checkouts' arguments as typed, and none is a branch to read a PR of.
    git(repo, 'tag', 'v1.2.0', 'main')
    const short = execFileSync('git', ['rev-parse', '--short', 'HEAD'], { cwd: member })
      .toString()
      .trim()
    git(member, 'checkout', '-q', '--detach', short)
    git(member, 'checkout', '-q', 'v1.2.0')
    git(member, 'checkout', '-q', 'HEAD~0')
    git(member, 'checkout', '-q', '-')
    git(member, 'checkout', '-q', 'ana/cin-12-three')

    const branches = await commandsFor(member).getRuntimeGameMemberBranches('id:wt-1')

    expect(branches).toEqual(['ana/cin-12-three', 'ana/cin-12-two', 'ana/cin-12'])
    const options = vi.mocked(gitExecFileAsync).mock.calls.map(([, one]) => one)
    expect(options.length).toBeGreaterThanOrEqual(3)
    for (const one of options) {
      expect(one).toMatchObject({ cwd: member, timeout: GAME_MEMBER_GIT_TIMEOUT_MS })
    }
  })

  it('reads it over SSH with git commands the relay admits', async () => {
    const exec = vi.fn(async (args: string[]) => {
      if (args[0] === 'log') {
        return { stdout: 'checkout: moving from main to b\ncheckout: moving from a to main\n' }
      }
      if (args[0] === 'for-each-ref') {
        return { stdout: 'refs/heads/a\nrefs/heads/b\nrefs/heads/main\n' }
      }
      if (args[0] === 'symbolic-ref') {
        return { stdout: 'refs/remotes/origin/main\n' }
      }
      return { stdout: '' }
    })
    getSshGitProviderMock.mockReturnValue({ exec })

    const branches = await commandsFor('/remote/wt', 'conn-1').getRuntimeGameMemberBranches(
      'id:wt-1'
    )

    expect(branches).toEqual(['b', 'a'])
    expect(exec).toHaveBeenCalledWith(GAME_MEMBER_REFLOG_ARGS, '/remote/wt')
    expect(exec).toHaveBeenCalledWith(GAME_MEMBER_HEADS_ARGS, '/remote/wt')
    for (const [args] of exec.mock.calls) {
      expect(() => validateGitExecArgs(args)).not.toThrow()
    }
  })
})

import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { GlobalSettings } from '../../shared/global-settings-types'
import {
  GAME_MEMBER_REFLOG_ARGS,
  gameMemberBranchesOfReflog
} from '../../shared/orchestrator-game-member-branches'
import { validateGitExecArgs } from '../../relay/git-exec-validator'
import { RuntimeGitCommands, type ResolvedRuntimeGitWorktree } from './orca-runtime-git'

const getSshGitProviderMock = vi.hoisted(() => vi.fn())

vi.mock('../providers/ssh-git-dispatch', () => ({
  getSshGitProvider: getSshGitProviderMock
}))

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

  it('names the branches a linked worktree left, and none of the main checkout', async () => {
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

    const subjects = await commandsFor(member).getRuntimeGitHeadReflogSubjects('id:wt-1')

    expect(gameMemberBranchesOfReflog(subjects)).toEqual([
      'ana/cin-12-three',
      'ana/cin-12-two',
      'ana/cin-12'
    ])
  })

  it('reads it over SSH with a git command the relay admits', async () => {
    const exec = vi.fn().mockResolvedValue({ stdout: 'checkout: moving from a to b\n', stderr: '' })
    getSshGitProviderMock.mockReturnValue({ exec })

    const subjects = await commandsFor('/remote/wt', 'conn-1').getRuntimeGitHeadReflogSubjects(
      'id:wt-1'
    )

    expect(subjects).toBe('checkout: moving from a to b\n')
    expect(exec).toHaveBeenCalledWith(GAME_MEMBER_REFLOG_ARGS, '/remote/wt')
    expect(() => validateGitExecArgs(GAME_MEMBER_REFLOG_ARGS)).not.toThrow()
  })
})

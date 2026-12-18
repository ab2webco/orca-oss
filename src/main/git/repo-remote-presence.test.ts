import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type * as Runner from './runner'

const { gitSpawns } = vi.hoisted(() => ({ gitSpawns: [] as string[][] }))

vi.mock('./runner', async (importOriginal) => {
  const actual = await importOriginal<typeof Runner>()
  return {
    ...actual,
    gitExecFileAsync: (args: string[], options: Parameters<typeof actual.gitExecFileAsync>[1]) => {
      gitSpawns.push(args)
      return actual.gitExecFileAsync(args, options)
    }
  }
})

import { _resetRepoRemotePresenceCache, repoHasRemote } from './repo-remote-presence'

function git(cwd: string, ...args: string[]): void {
  execFileSync('git', args, { cwd, stdio: 'ignore' })
}

describe('repoHasRemote', () => {
  let root: string
  let repo: string

  beforeEach(() => {
    _resetRepoRemotePresenceCache()
    gitSpawns.length = 0
    root = mkdtempSync(join(tmpdir(), 'orca-remote-presence-'))
    repo = join(root, 'repo')
    execFileSync('git', ['init', '-q', repo])
    git(
      repo,
      '-c',
      'user.name=t',
      '-c',
      'user.email=t@t',
      'commit',
      '-q',
      '--allow-empty',
      '-m',
      'i'
    )
  })

  afterEach(() => {
    rmSync(root, { recursive: true, force: true })
  })

  it('asks git once for a repo with no remote and answers from cache after', async () => {
    expect(await repoHasRemote({ repoPath: repo })).toBe(false)
    expect(await repoHasRemote({ repoPath: repo })).toBe(false)
    expect(await repoHasRemote({ repoPath: repo })).toBe(false)

    expect(gitSpawns).toEqual([['remote']])
  })

  it('notices a remote added while running without waiting for a timeout', async () => {
    expect(await repoHasRemote({ repoPath: repo })).toBe(false)

    git(repo, 'remote', 'add', 'origin', 'https://github.com/acme/widgets.git')

    expect(await repoHasRemote({ repoPath: repo })).toBe(true)
    expect(gitSpawns).toHaveLength(2)
  })

  it('answers for a linked worktree from the common config', async () => {
    const worktree = join(root, 'wt')
    git(repo, 'worktree', 'add', '-q', '-b', 'feature', worktree)

    expect(await repoHasRemote({ repoPath: worktree })).toBe(false)
    git(repo, 'remote', 'add', 'origin', 'https://gitlab.com/acme/widgets.git')
    expect(await repoHasRemote({ repoPath: worktree })).toBe(true)
  })

  it('does not cache a failed probe as an answer', async () => {
    const notARepo = join(root, 'missing')

    expect(await repoHasRemote({ repoPath: notARepo })).toBeNull()
    expect(await repoHasRemote({ repoPath: notARepo })).toBeNull()

    expect(gitSpawns).toHaveLength(2)
  })
})

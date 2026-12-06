import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { readGamePrFiles } from './orchestrator-game-pr-files'

const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@e', ...args], {
    cwd,
    encoding: 'utf8'
  }).trim()

const commit = (cwd: string, file: string, text: string): string => {
  writeFileSync(path.join(cwd, file), text)
  git(cwd, 'add', '-A')
  git(cwd, 'commit', '--quiet', '-m', file)
  return git(cwd, 'rev-parse', 'HEAD')
}

describe('readGamePrFiles (ORCA-1600)', () => {
  const dirs: string[] = []
  const dir = (): string => {
    const one = mkdtempSync(path.join(tmpdir(), 'orca-pr-files-'))
    dirs.push(one)
    return one
  }

  afterEach(() => {
    dirs.splice(0).forEach((one) => rmSync(one, { recursive: true, force: true }))
  })

  it("reads the PR's files against its merge base, past a stale local main", async () => {
    const origin = dir()
    git(origin, 'init', '--quiet', '--bare', '--initial-branch=main')
    const author = dir()
    git(author, 'clone', '--quiet', origin, '.')
    git(author, 'checkout', '--quiet', '-b', 'main')
    commit(author, 'base.txt', 'base')
    git(author, 'push', '--quiet', 'origin', 'main')
    const lead = dir()
    git(lead, 'clone', '--quiet', origin, '.')

    git(author, 'checkout', '--quiet', '-b', 'feature')
    commit(author, 'ssh.ts', 'one')
    const head = commit(author, 'notes.md', 'two')
    git(author, 'push', '--quiet', 'origin', 'HEAD:refs/pull/7/head')
    // Why a later main: its files are not the PR's, though the lead's clone has not seen them.
    git(author, 'checkout', '--quiet', 'main')
    commit(author, 'later.txt', 'later')
    git(author, 'push', '--quiet', 'origin', 'main')

    const files = await readGamePrFiles({ cwd: lead, ref: 'pull/7/head', headSha: head })

    expect(files.sort()).toEqual(['notes.md', 'ssh.ts'])
  })

  it('rejects when the head cannot be read', async () => {
    const lonely = dir()
    git(lonely, 'init', '--quiet')

    await expect(
      readGamePrFiles({ cwd: lonely, ref: 'pull/7/head', headSha: 'a1b2c3d4e5f6' })
    ).rejects.toThrow()
  })
})

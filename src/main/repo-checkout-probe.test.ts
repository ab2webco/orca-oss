import { execFileSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { probeCheckoutWithin } from './repo-checkout-probe'

describe('probeCheckoutWithin (ORCA-1808)', () => {
  let dir: string
  const probe = probeCheckoutWithin(3000)

  function gitRepo(name: string, remote?: string): string {
    const path = join(dir, name)
    mkdirSync(path)
    execFileSync('git', ['init', '-q'], { cwd: path })
    if (remote) {
      execFileSync('git', ['remote', 'add', 'origin', remote], { cwd: path })
    }
    return path
  }

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'orca-1808-probe-'))
  })

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  it('reads a folder project as a folder', async () => {
    const path = join(dir, 'notes')
    mkdirSync(path)

    expect(await probe(path, 'folder')).toEqual({ kind: 'folder' })
  })

  it('does not read a file as a folder project', async () => {
    const path = join(dir, 'file.txt')
    writeFileSync(path, 'x')

    expect(await probe(path, 'folder')).toBeNull()
  })

  it('reads a git repo with no remote as one without a remote', async () => {
    expect(await probe(gitRepo('local-only'), 'git')).toEqual({ kind: 'git', remoteKey: null })
  })

  it("reads a git repo's remote key", async () => {
    const path = gitRepo('miku-bot', 'https://github.com/ava/miku-bot.git')

    expect(await probe(path, 'git')).toEqual({ kind: 'git', remoteKey: 'github.com/ava/miku-bot' })
  })

  it('cannot tell for a git project whose folder is not a git repo', async () => {
    const path = join(dir, 'plain')
    mkdirSync(path)

    expect(await probe(path, 'git')).toBeNull()
  })
})

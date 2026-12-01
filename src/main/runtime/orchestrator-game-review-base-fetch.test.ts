import { execFileSync } from 'node:child_process'
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { OrcaRuntimeService } from './orca-runtime'

// Why: a reviewer's base is origin/<author branch>, which this Orca's clone never fetched when the author runs on another host (ORCA-1516).
const git = (cwd: string, ...args: string[]): string =>
  execFileSync('git', args, { cwd, encoding: 'utf8' }).trim()

const dirs: string[] = []
afterEach(() => {
  dirs.splice(0).forEach((dir) => rmSync(dir, { recursive: true, force: true }))
})

describe('a reviewer worktree based on an author branch this clone never fetched', () => {
  it('fetches the exact branch before the worktree is created', async () => {
    const root = mkdtempSync(path.join(tmpdir(), 'review-base-'))
    dirs.push(root)
    const origin = path.join(root, 'origin')
    const author = path.join(root, 'author')
    const home = path.join(root, 'home')
    git(root, 'init', '-q', '--bare', '-b', 'main', origin)
    git(root, 'clone', '-q', origin, author)
    git(author, 'config', 'user.email', 'a@example.com')
    git(author, 'config', 'user.name', 'a')
    git(author, 'commit', '-q', '--allow-empty', '-m', 'base')
    git(author, 'push', '-q', 'origin', 'HEAD:main')
    git(root, 'clone', '-q', origin, home)
    git(author, 'switch', '-q', '-c', 'ana/cin-12')
    writeFileSync(path.join(author, 'change.txt'), 'x')
    git(author, 'add', '.')
    git(author, 'commit', '-q', '-m', 'author work')
    git(author, 'push', '-q', 'origin', 'ana/cin-12')
    const head = git(author, 'rev-parse', 'HEAD')

    const runtime = new OrcaRuntimeService(null)
    const base = await runtime.resolveRemoteTrackingBase(home, 'origin/ana/cin-12')
    expect(base).toMatchObject({ remote: 'origin', branch: 'ana/cin-12' })
    expect(await runtime.hasRemoteTrackingRef(home, base!)).toBe(false)

    expect(await runtime.getOrStartRemoteTrackingBaseRefresh(home, base!)).toEqual({ ok: true })
    expect(git(home, 'rev-parse', 'refs/remotes/origin/ana/cin-12')).toBe(head)
  })
})

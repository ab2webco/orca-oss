import { describe, expect, it } from 'vitest'
import { isGameMemberWorktreeGone } from './game-member-worktree-presence'
import type { Repo } from '../../shared/repo-types'
import type { RuntimeWorktreeScanResult } from './repo-worktree-resolution-scan'

const repo = (id: string, extra: Partial<Repo> = {}): Repo =>
  ({ id, path: `/r/${id}`, ...extra }) as Repo

const worktree = (path: string) => ({
  path,
  head: 'abc',
  branch: 'b',
  isBare: false,
  isMainWorktree: false
})

function deps(repos: Repo[], scan: RuntimeWorktreeScanResult) {
  return {
    reposWithId: (id: string) => repos.filter((one) => one.id === id),
    scan: async () => scan
  }
}

describe('isGameMemberWorktreeGone (ORCA-832)', () => {
  it('is gone when its repo answered without it', async () => {
    const result = await isGameMemberWorktreeGone(
      'repo1::/w/orca-681',
      deps([repo('repo1')], { ok: true, worktrees: [worktree('/w/orca-682')] })
    )
    expect(result).toBe(true)
  })

  it('is present when its repo still lists it', async () => {
    const result = await isGameMemberWorktreeGone(
      'repo1::/w/orca-681',
      deps([repo('repo1')], { ok: true, worktrees: [worktree('/w/orca-681')] })
    )
    expect(result).toBe(false)
  })

  it('is not gone when the repo could not be scanned, as with an SSH host offline', async () => {
    const result = await isGameMemberWorktreeGone(
      'repo1::/w/orca-681',
      deps([repo('repo1')], { ok: false, worktrees: [] })
    )
    expect(result).toBe(false)
  })

  it('is gone when its repo is no longer in Orca', async () => {
    const result = await isGameMemberWorktreeGone(
      'repo1::/w/orca-681',
      deps([], { ok: true, worktrees: [] })
    )
    expect(result).toBe(true)
  })

  it('never judges a folder workspace or an id it cannot parse', async () => {
    const folder = deps([repo('repo1', { kind: 'folder' } as Partial<Repo>)], {
      ok: true,
      worktrees: []
    })
    expect(await isGameMemberWorktreeGone('repo1::/w/f', folder)).toBe(false)
    expect(await isGameMemberWorktreeGone('no-separator', folder)).toBe(false)
  })
  it('is gone when a local folder workspace no longer has its folder', async () => {
    const folder = repo('repo1', { kind: 'folder', connectionId: null } as Partial<Repo>)
    const result = await isGameMemberWorktreeGone('repo1::/w/f', {
      ...deps([folder], { ok: true, worktrees: [] }),
      folderMissing: async (_repo, path) => path === '/w/f'
    })
    expect(result).toBe(true)
  })

  it('keeps a folder workspace whose folder is there', async () => {
    const local = repo('repo1', { kind: 'folder' } as Partial<Repo>)
    const result = await isGameMemberWorktreeGone('repo1::/w/f', {
      ...deps([local], { ok: true, worktrees: [] }),
      folderMissing: async () => false
    })
    expect(result).toBe(false)
  })

  // Why (ORCA-1483): a folder over SSH was never judged, so its paused member never aged out.
  it('asks the SSH host of a folder workspace, and keeps it while that host cannot tell', async () => {
    const remote = repo('repo2', { kind: 'folder', connectionId: 'ssh-1' } as Partial<Repo>)
    const asked: [string | null | undefined, string][] = []
    const onHost = (missing: boolean) => ({
      ...deps([remote], { ok: true, worktrees: [] }),
      folderMissing: async (owner: Repo, path: string) => {
        asked.push([owner.connectionId, path])
        return missing
      }
    })

    expect(await isGameMemberWorktreeGone('repo2::/home/me/f', onHost(true))).toBe(true)
    expect(await isGameMemberWorktreeGone('repo2::/home/me/f', onHost(false))).toBe(false)
    expect(asked).toEqual([
      ['ssh-1', '/home/me/f'],
      ['ssh-1', '/home/me/f']
    ])
  })
})

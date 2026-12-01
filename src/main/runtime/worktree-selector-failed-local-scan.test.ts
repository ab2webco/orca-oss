import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

vi.mock('electron', () => ({
  BrowserWindow: { fromId: vi.fn(() => null) },
  webContents: { fromId: vi.fn(() => null) },
  ipcMain: { on: vi.fn(), removeListener: vi.fn(), emit: vi.fn(() => true) },
  app: { getPath: vi.fn(() => '/tmp'), isPackaged: false }
}))

const scanLocalRepoWorktreesForResolution = vi.hoisted(() => vi.fn())
vi.mock('./repo-worktree-resolution-scan', () => ({
  scanLocalRepoWorktreesForResolution
}))

vi.mock('./repo-worktree-admin-fingerprint', () => ({
  readRepoWorktreeAdminFingerprint: vi.fn(async () => null)
}))

import type { Repo } from '../../shared/repo-types'
import type { WorktreeMeta } from '../../shared/worktree/meta-types'
import { OrcaRuntimeService } from './orca-runtime'

function makeStore(repo: Repo, meta: Record<string, WorktreeMeta>) {
  return {
    getRepo: (id: string) => (id === repo.id ? repo : undefined),
    getRepos: () => [repo],
    getAllWorktreeMeta: () => meta,
    getWorktreeMeta: (id: string) => meta[id],
    setWorktreeMeta: (id: string, patch: Partial<WorktreeMeta>) => {
      meta[id] = { ...meta[id], ...patch } as WorktreeMeta
      return meta[id]
    },
    getAllWorktreeLineage: () => ({}),
    getAllWorkspaceLineage: () => ({}),
    removeWorktreeLineage: vi.fn(),
    removeWorkspaceLineage: vi.fn(),
    getGitHubCache: () => undefined,
    getSettings: () => ({ workspaceDir: '/tmp/workspaces', branchPrefix: 'none' }),
    getProjects: () => [],
    getFolderWorkspaces: () => [],
    getProjectGroups: () => []
  }
}

// ORCA-1145: a local `git worktree list` that failed once at launch is cached as zero rows for
// the scan TTL, so workerStart with `id:` failed although the window showed the worktree.
describe('an id: selector while the local worktree scan backs off after a failure', () => {
  let repoPath: string
  let repo: Repo
  let worktreeId: string

  beforeEach(() => {
    scanLocalRepoWorktreesForResolution.mockReset()
    scanLocalRepoWorktreesForResolution.mockResolvedValue({ ok: false, worktrees: [] })
    repoPath = mkdtempSync(join(tmpdir(), 'orca-1145-'))
    repo = { id: 'repo-1', path: repoPath, displayName: 'App', badgeColor: 'blue', addedAt: 1 }
    worktreeId = `${repo.id}::${repoPath}`
  })

  afterEach(() => {
    rmSync(repoPath, { recursive: true, force: true })
  })

  it('starts a worker in a worktree the window already discovered', async () => {
    const runtime = new OrcaRuntimeService(
      makeStore(repo, { [worktreeId]: { displayName: 'main' } as WorktreeMeta }) as never
    )

    // Why showManagedTerminalWorkspace: it is the resolver orchestration.workerStart calls.
    await expect(runtime.showManagedTerminalWorkspace(`id:${worktreeId}`)).resolves.toMatchObject({
      id: worktreeId,
      repoId: repo.id,
      path: repoPath
    })
    await expect(runtime.showManagedWorktree(`id:${worktreeId}`)).resolves.toMatchObject({
      id: worktreeId
    })
    // Why: the spawn-pressure backoff still holds; the fallback must not respawn Git.
    expect(scanLocalRepoWorktreesForResolution).toHaveBeenCalledOnce()
  })

  it('still refuses a worktree the store has never seen', async () => {
    const runtime = new OrcaRuntimeService(makeStore(repo, {}) as never)

    await expect(runtime.showManagedTerminalWorkspace(`id:${worktreeId}`)).rejects.toThrow(
      'selector_not_found'
    )
  })

  it('still refuses a stored worktree whose directory is gone', async () => {
    const missing = join(repoPath, 'deleted-outside-orca')
    const missingId = `${repo.id}::${missing}`
    const runtime = new OrcaRuntimeService(
      makeStore(repo, { [missingId]: { displayName: 'gone' } as WorktreeMeta }) as never
    )

    await expect(runtime.showManagedTerminalWorkspace(`id:${missingId}`)).rejects.toThrow(
      'selector_not_found'
    )
  })

  it('trusts a healthy scan that no longer lists the worktree over the store', async () => {
    scanLocalRepoWorktreesForResolution.mockResolvedValue({ ok: true, worktrees: [] })
    const runtime = new OrcaRuntimeService(
      makeStore(repo, { [worktreeId]: { displayName: 'main' } as WorktreeMeta }) as never
    )

    await expect(runtime.showManagedTerminalWorkspace(`id:${worktreeId}`)).rejects.toThrow(
      'selector_not_found'
    )
  })
})

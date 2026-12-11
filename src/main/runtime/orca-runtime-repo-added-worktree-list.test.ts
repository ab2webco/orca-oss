import { describe, expect, it } from 'vitest'
import { getDefaultSettings } from '../../shared/constants'
import { OrcaRuntimeService } from './orca-runtime'

// ORCA-1686: the reopen e2e asked for the lead's worktree right after the renderer added its repo.
const REPO = {
  id: 'repo-1',
  path: '/tmp/folder-project',
  displayName: 'folder-project',
  badgeColor: 'blue',
  addedAt: 1,
  kind: 'folder'
} as const

function runtimeWithRepos(repos: unknown[]): OrcaRuntimeService {
  const meta: Record<string, Record<string, unknown>> = {}
  const store = {
    getRepos: () => repos,
    getRepo: (id: string) => (repos as { id: string }[]).find((one) => one.id === id),
    getAllWorktreeMeta: () => meta,
    getWorktreeMeta: (id: string) => meta[id],
    setWorktreeMeta: (id: string, patch: Record<string, unknown>) => {
      meta[id] = { ...meta[id], ...patch }
      return meta[id]
    },
    getAllWorktreeLineage: () => ({}),
    getSettings: () => getDefaultSettings('/tmp'),
    flushOrThrow: () => {}
  } as never
  return new OrcaRuntimeService(store)
}

describe('worktrees of a repo the renderer just added (ORCA-1686)', () => {
  it('lists them at once, though a list a moment before saw no repo', async () => {
    const repos: unknown[] = []
    const runtime = runtimeWithRepos(repos)
    await expect(runtime.listManagedWorktrees()).resolves.toMatchObject({ totalCount: 0 })

    // Why: the repos IPC adds to the store and tells the runtime only through this call.
    repos.push(REPO)
    runtime.notifyReposChangedForRemoteClients()

    const listed = await runtime.listManagedWorktrees()
    expect(listed.totalCount).toBe(1)
    await expect(
      runtime.showManagedWorktree(`id:${listed.worktrees[0]?.id}`)
    ).resolves.toMatchObject({
      repoId: 'repo-1'
    })
  })
})

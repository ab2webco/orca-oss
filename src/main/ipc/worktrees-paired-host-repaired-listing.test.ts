import { fileURLToPath } from 'node:url'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { GitWorktreeInfo } from '../../shared/worktree/types'
import type { WorktreeMeta } from '../../shared/worktree/meta-types'
import type { StoreOwnedPersistedState } from '../persistence/loading-store/store-owned-state'
import { repairPairedHostRepoRecords } from '../persistence/tracking-repos/paired-host-repo-repair'
import { listWorktreesMock } from './worktrees-test-module-mocks'
import { handlers, setupWorktreeHandlers, store } from './worktrees-test-harness'

type RendererStore = {
  getState: () => {
    fetchWorktrees: (repoId: string) => Promise<unknown>
    worktreesByRepo: Record<string, { path: string }[] | undefined>
  }
  setState: (state: object) => void
}
type RendererHarness = {
  createTestStore: () => RendererStore
  listDetectedMock: { mockImplementation: (run: (args: unknown) => Promise<unknown>) => void }
  resetRemoteRuntimeMocks: () => void
  resetWorktreeSliceModuleMemory: () => void
}

// Why a run-time path: no typecheck project holds both the main IPC graph and the renderer store graph.
const RENDERER_HARNESS = fileURLToPath(
  new URL('../../renderer/src/store/slices/worktrees-slice-test-harness.ts', import.meta.url)
)
const loadRenderer = async (): Promise<RendererHarness> =>
  (await import(/* @vite-ignore */ RENDERER_HARNESS)) as RendererHarness

vi.mock('electron', async () =>
  (await import('./worktrees-test-module-mocks')).electronModuleMock()
)
vi.mock('../git/worktree', async () =>
  (await import('./worktrees-test-module-mocks')).gitWorktreeModuleMock()
)
vi.mock('../git/runner', async () =>
  (await import('./worktrees-test-module-mocks')).gitRunnerModuleMock()
)
vi.mock('../git/repo', async () =>
  (await import('./worktrees-test-module-mocks')).gitRepoModuleMock()
)
vi.mock('../git/git-username', async (importOriginal) => ({
  ...(await importOriginal<Record<string, unknown>>()),
  resolveLocalGitUsername: (await import('./worktrees-test-module-mocks'))
    .resolveLocalGitUsernameMock
}))
vi.mock('../github/client', async () =>
  (await import('./worktrees-test-module-mocks')).githubClientModuleMock()
)
vi.mock('../source-control/hosted-review', async () =>
  (await import('./worktrees-test-module-mocks')).hostedReviewModuleMock()
)
vi.mock('../providers/ssh-git-dispatch', async () =>
  (await import('./worktrees-test-module-mocks')).sshGitDispatchModuleMock()
)
vi.mock('../providers/ssh-filesystem-dispatch', async () =>
  (await import('./worktrees-test-module-mocks')).sshFilesystemDispatchModuleMock()
)
vi.mock('./worktree-symlinks', async () =>
  (await import('./worktrees-test-module-mocks')).worktreeSymlinksModuleMock()
)
vi.mock('./ssh', async () => (await import('./worktrees-test-module-mocks')).sshModuleMock())
vi.mock('../hooks', async () => (await import('./worktrees-test-module-mocks')).hooksModuleMock())
vi.mock('../setup-runner-script-text', async (importOriginal) =>
  (await import('./worktrees-test-module-mocks')).setupRunnerScriptTextModuleMock(
    (await importOriginal()) as Record<string, unknown>
  )
)
vi.mock('../worktree-runner-script', async (importOriginal) =>
  (await import('./worktrees-test-module-mocks')).worktreeRunnerScriptModuleMock(
    (await importOriginal()) as Record<string, unknown>
  )
)
vi.mock('../effective-hook-config', async (importOriginal) =>
  (await import('./worktrees-test-module-mocks')).effectiveHookConfigModuleMock(
    (await importOriginal()) as Record<string, unknown>
  )
)
vi.mock('../setup-hook-env-vars', async (importOriginal) =>
  (await import('./worktrees-test-module-mocks')).setupHookEnvVarsModuleMock(
    (await importOriginal()) as Record<string, unknown>
  )
)
vi.mock('./worktree-logic', async (importOriginal) =>
  (await import('./worktrees-test-module-mocks')).worktreeLogicModuleMock(
    (await importOriginal()) as Record<string, unknown>
  )
)
vi.mock('../terminal-history-deletion', async () =>
  (await import('./worktrees-test-module-mocks')).terminalHistoryDeletionModuleMock()
)
vi.mock('../ports/advertised-url-watcher', async () =>
  (await import('./worktrees-test-module-mocks')).advertisedUrlWatcherModuleMock()
)
vi.mock('../workspace-cleanup-scan-snapshot', async () =>
  (await import('./worktrees-test-module-mocks')).workspaceCleanupScanSnapshotModuleMock()
)
vi.mock('../workspace-space-analysis-snapshot', async () =>
  (await import('./worktrees-test-module-mocks')).workspaceSpaceAnalysisSnapshotModuleMock()
)
vi.mock('../workspace-cleanup-removal-snapshot-prune', async () =>
  (await import('./worktrees-test-module-mocks')).workspaceCleanupRemovalSnapshotPruneModuleMock()
)
vi.mock('../runtime/worktree-teardown', async () =>
  (await import('./worktrees-test-module-mocks')).worktreeTeardownModuleMock()
)
vi.mock('./pty', async () => (await import('./worktrees-test-module-mocks')).ptyModuleMock())

const ENVIRONMENTS = [{ id: 'env-paired', name: 'paired' }]
const MAIN = '/work/app'
const CHECKOUTS: GitWorktreeInfo[] = [
  { path: MAIN, head: 'a1', branch: 'refs/heads/main', isBare: false, isMainWorktree: true },
  {
    path: `${MAIN}-one`,
    head: 'b2',
    branch: 'refs/heads/one',
    isBare: false,
    isMainWorktree: false
  },
  {
    path: `${MAIN}-two`,
    head: 'c3',
    branch: 'refs/heads/two',
    isBare: false,
    isMainWorktree: false
  },
  { path: `${MAIN}-detached`, head: 'd4', branch: '', isBare: false, isMainWorktree: false }
]

/** The live shape: the project stamped with the paired host's name, its main checkout recorded here,
 *  and one linked worktree's row still carrying the paired host's name stamp. */
function stampedState(): StoreOwnedPersistedState {
  const row = (hostId: string) => ({ displayName: '', hostId, lastActivityAt: 1 })
  return {
    repos: [
      {
        id: 'app',
        path: MAIN,
        displayName: 'app',
        badgeColor: 'blue',
        addedAt: 1,
        kind: 'git',
        executionHostId: 'runtime:paired'
      }
    ],
    worktreeMeta: {
      [`app::${MAIN}`]: row('local'),
      [`app::${MAIN}-one`]: row('runtime:paired'),
      [`app::${MAIN}-two`]: row('local'),
      [`app::${MAIN}-detached`]: row('local')
    },
    worktreeLineageById: {},
    workspaceLineageByChildKey: {},
    workspaceSession: { activeRepoId: null, activeWorktreeId: null, tabsByWorktree: {} },
    settings: {},
    sparsePresetsByRepo: {}
  } as unknown as StoreOwnedPersistedState
}

function serveMainFrom(state: StoreOwnedPersistedState, renderer: RendererHarness): void {
  store.getRepos.mockImplementation(() => state.repos)
  store.getRepo.mockImplementation((id) => state.repos.find((repo) => repo.id === id))
  store.getWorktreeMeta.mockImplementation((id) => state.worktreeMeta[id])
  store.getAllWorktreeMeta.mockImplementation(() => state.worktreeMeta)
  store.setWorktreeMeta.mockImplementation((id, patch) => {
    state.worktreeMeta[id] = { ...state.worktreeMeta[id], ...(patch as WorktreeMeta) }
    return state.worktreeMeta[id]
  })
  store.getProjectHostSetups.mockReturnValue([])
  listWorktreesMock.mockResolvedValue(CHECKOUTS)
  renderer.listDetectedMock.mockImplementation(async (args) =>
    handlers['worktrees:listDetected'](null, args)
  )
}

describe("a restored project's worktree rows reach the sidebar (ORCA-1808)", () => {
  let renderer: RendererHarness

  beforeEach(async () => {
    renderer = await loadRenderer()
    setupWorktreeHandlers()
    renderer.resetWorktreeSliceModuleMemory()
    renderer.resetRemoteRuntimeMocks()
  })

  it('lists all four checkouts when one linked row carried the paired host name stamp', async () => {
    const state = stampedState()
    expect(repairPairedHostRepoRecords(state, ENVIRONMENTS, new Set(['app']))).toBe(true)
    serveMainFrom(state, renderer)
    const sidebar = renderer.createTestStore()
    sidebar.setState({ repos: state.repos })

    await sidebar.getState().fetchWorktrees('app')

    expect(sidebar.getState().worktreesByRepo.app?.map((row) => row.path)).toEqual(
      CHECKOUTS.map((one) => one.path)
    )
  })
})

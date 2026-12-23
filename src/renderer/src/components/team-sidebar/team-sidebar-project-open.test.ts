import { beforeEach, describe, expect, it, vi } from 'vitest'

const select = vi.fn()
vi.mock('./team-sidebar-follow', () => ({
  selectTeamSidebarRow: (...args: unknown[]) => select(...args)
}))

type Listed = { id: string; isMainWorktree: boolean }
const fake: { worktreesByRepo: Record<string, Listed[]>; loaded: Record<string, Listed[]> } = {
  worktreesByRepo: {},
  loaded: {}
}
const setActiveRepo = vi.fn()
const fetchWorktrees = vi.fn(async (repoId: string) => {
  fake.worktreesByRepo[repoId] = fake.loaded[repoId] ?? []
})
vi.mock('@/store', () => ({
  useAppStore: {
    getState: () => ({ worktreesByRepo: fake.worktreesByRepo, fetchWorktrees, setActiveRepo })
  }
}))

const { openTeamSidebarLocalRepo } = await import('./team-sidebar-project-open')

describe('openTeamSidebarLocalRepo', () => {
  beforeEach(() => {
    select.mockReset()
    setActiveRepo.mockReset()
    fetchWorktrees.mockClear()
    fake.worktreesByRepo = {}
    fake.loaded = {}
  })

  it("loads this computer's repo and opens its main worktree, so Start lead has a workspace", async () => {
    fake.loaded = {
      'r-mac': [
        { id: 'w-feature', isMainWorktree: false },
        { id: 'w-main', isMainWorktree: true }
      ]
    }

    await openTeamSidebarLocalRepo('r-mac')

    expect(fetchWorktrees).toHaveBeenCalledWith('r-mac')
    expect(setActiveRepo).toHaveBeenCalledWith('r-mac')
    expect(select).toHaveBeenCalledWith({ kind: 'project', repoId: 'r-mac', worktreeId: 'w-main' })
  })

  it('still selects the repo when it lists no worktree', async () => {
    await openTeamSidebarLocalRepo('r-mac')

    expect(setActiveRepo).toHaveBeenCalledWith('r-mac')
    expect(select).toHaveBeenCalledWith({ kind: 'project', repoId: 'r-mac', worktreeId: null })
  })

  it('still selects the repo, and rejects nothing, when its worktrees cannot be loaded', async () => {
    fetchWorktrees.mockRejectedValueOnce(new Error('host gone'))
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {})

    await expect(openTeamSidebarLocalRepo('r-mac')).resolves.toBeUndefined()

    expect(setActiveRepo).toHaveBeenCalledWith('r-mac')
    expect(select).toHaveBeenCalledWith({ kind: 'project', repoId: 'r-mac', worktreeId: null })
    expect(warn).toHaveBeenCalledTimes(1)
    warn.mockRestore()
  })
})

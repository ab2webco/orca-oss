import { beforeEach, describe, expect, it, vi } from 'vitest'

const select = vi.fn()
const openLocal = vi.fn(async () => undefined)
vi.mock('./team-sidebar-follow', () => ({
  selectTeamSidebarRow: (...args: unknown[]) => select(...args)
}))
vi.mock('./team-sidebar-project-open', () => ({
  openTeamSidebarLocalRepo: (...args: unknown[]) => openLocal(...(args as []))
}))

type Repo = { id: string; displayName: string; executionHostId?: string }
type Worktree = { id: string; lastActivityAt: number }
const fake: {
  repos: Repo[]
  worktreesByRepo: Record<string, Worktree[]>
  leads: {
    projectName: string
    hostId: string
    paneKey: string | null
    worktreeId: string | null
    label: string | null
  }[]
} = { repos: [], worktreesByRepo: {}, leads: [] }
vi.mock('@/store', () => ({
  useAppStore: { getState: () => ({ repos: fake.repos, worktreesByRepo: fake.worktreesByRepo }) }
}))
vi.mock('./use-team-sidebar-leads', () => ({
  useTeamSidebarLeadRowsStore: { getState: () => ({ rows: fake.leads }) }
}))

const { openTeamSidebarProjectOfRepo } = await import('./team-sidebar-project-pick')

describe('openTeamSidebarProjectOfRepo', () => {
  beforeEach(() => {
    select.mockReset()
    openLocal.mockClear()
    fake.repos = [
      { id: 'r-mac', displayName: 'tambora-web' },
      { id: 'r-m1', displayName: 'tambora-web', executionHostId: 'runtime:m1' },
      { id: 'r-other', displayName: 'site' }
    ]
    fake.worktreesByRepo = {
      'r-mac': [{ id: 'w-mac', lastActivityAt: 10 }],
      'r-m1': [{ id: 'w-m1', lastActivityAt: 50 }],
      'r-other': [{ id: 'w-site', lastActivityAt: 90 }]
    }
    fake.leads = []
  })

  it('opens the lead of a project found on a paired host, as its Team row does', () => {
    fake.leads = [
      {
        projectName: 'tambora-web',
        hostId: 'runtime:m1',
        paneKey: 'tab:lead',
        worktreeId: 'w-m1',
        label: 'Bruno'
      }
    ]

    expect(openTeamSidebarProjectOfRepo('r-m1')).toBe(true)

    // Why its host: without it the lead's worktree on the paired host never opens (ORCA-1783).
    expect(select).toHaveBeenCalledWith({
      kind: 'lead',
      paneKey: 'tab:lead',
      worktreeId: 'w-m1',
      executionHostId: 'runtime:m1',
      name: 'Bruno'
    })
  })

  it("opens a project with no lead on this computer's newest workspace, whichever host matched", () => {
    expect(openTeamSidebarProjectOfRepo('r-m1')).toBe(true)

    expect(select).toHaveBeenCalledWith({ kind: 'project', repoId: 'r-mac', worktreeId: 'w-mac' })
  })

  it("opens this computer's repo when the project has no workspace loaded", () => {
    fake.worktreesByRepo = {}

    expect(openTeamSidebarProjectOfRepo('r-m1')).toBe(true)

    expect(openLocal).toHaveBeenCalledWith('r-mac')
    expect(select).not.toHaveBeenCalled()
  })

  it('opens nothing for a repo that is gone', () => {
    expect(openTeamSidebarProjectOfRepo('r-gone')).toBe(false)

    expect(select).not.toHaveBeenCalled()
  })
})

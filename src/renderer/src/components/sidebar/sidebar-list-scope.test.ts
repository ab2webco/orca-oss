import { describe, expect, it, vi } from 'vitest'

vi.mock('@/components/team-sidebar/team-sidebar-project-prefs-store', () => ({
  updateTeamSidebarProjectPrefs: vi.fn()
}))

const { sidebarListScopeRepoIds } = await import('./sidebar-list-scope')
const { scopedFilterRepoIds } = await import('./sidebar-list-scope-store')

const NOW = 1_000_000_000_000

type Entry = Parameters<typeof sidebarListScopeRepoIds>[0][number]

function project(name: string, repos: [string, string][], extra: Partial<Entry> = {}): Entry {
  return {
    key: name,
    repoId: repos[0][0],
    repoIds: repos.map(([id]) => id),
    name,
    workspaceCount: repos.length,
    latestWorktreeId: null,
    hosts: [...new Set(repos.map(([, host]) => host))].map((hostId) => ({
      hostId,
      label: hostId,
      count: 1
    })),
    worktrees: repos.map(([id, hostId]) => ({ id: `${id}-wt`, hostId })),
    lastActivityAt: NOW - 1_000,
    working: 0,
    needsYou: 0,
    hasLead: false,
    ...extra
  }
}

const hostOf: Record<string, string> = {
  'oss-here': 'local',
  'oss-m1': 'runtime:m1',
  'cineco-m1': 'runtime:m1',
  'tambora-here': 'local'
}
const PROJECTS = [
  project(
    'orca-oss',
    [
      ['oss-here', 'local'],
      ['oss-m1', 'runtime:m1']
    ],
    { hasLead: true, working: 1 }
  ),
  project('cineco', [['cineco-m1', 'runtime:m1']]),
  project('tambora', [['tambora-here', 'local']])
]
const scope = (filter: Partial<Parameters<typeof sidebarListScopeRepoIds>[1]>): string[] | null =>
  sidebarListScopeRepoIds(
    PROJECTS,
    { chip: 'all', hostId: null, query: '', ...filter },
    (id) => hostOf[id],
    NOW
  )

describe('sidebarListScopeRepoIds', () => {
  it('narrows nothing with All, every host and no search', () => {
    expect(scope({})).toBeNull()
  })

  it("keeps a chip's projects with every repo they hold", () => {
    expect(scope({ chip: 'lead' })).toEqual(['oss-here', 'oss-m1'])
  })

  it("keeps only the chosen host's repos, even of a project on two hosts", () => {
    expect(scope({ hostId: 'runtime:m1' })?.sort()).toEqual(['cineco-m1', 'oss-m1'])
  })

  it('searches every project by name, whatever the chip', () => {
    expect(scope({ chip: 'lead', query: 'TAMB' })).toEqual(['tambora-here'])
  })

  it('keeps no repo when nothing matches, which is not the same as no scope', () => {
    expect(scope({ query: 'nothing' })).toEqual([])
  })
})

describe('scopedFilterRepoIds', () => {
  it("leaves the person's own filter alone with no scope", () => {
    expect(scopedFilterRepoIds(['a'], null)).toEqual(['a'])
    expect(scopedFilterRepoIds([], null)).toEqual([])
  })

  it('takes the scope when the person filters no project', () => {
    expect(scopedFilterRepoIds([], ['a', 'b'])).toEqual(['a', 'b'])
  })

  it('keeps only the repos both keep', () => {
    expect(scopedFilterRepoIds(['b', 'c'], ['a', 'b'])).toEqual(['b'])
  })

  it('hides every repo when the scope keeps none, since an empty filter means all', () => {
    const kept = scopedFilterRepoIds([], [])
    expect(kept).toHaveLength(1)
    expect(Object.values(hostOf)).not.toContain(kept[0])
    expect(scopedFilterRepoIds(['c'], ['a'])).toEqual(kept)
  })
})

import { describe, expect, it } from 'vitest'
import {
  TEAM_SIDEBAR_RECENT_MS,
  teamSidebarListedProjects,
  teamSidebarProjectList,
  type TeamSidebarProjectEntry,
  type TeamSidebarProjectFilter
} from './team-sidebar-project-list'

const NOW = 100 * TEAM_SIDEBAR_RECENT_MS
const DAY = TEAM_SIDEBAR_RECENT_MS / 7

function project(
  name: string,
  over: Partial<TeamSidebarProjectEntry> = {}
): TeamSidebarProjectEntry {
  return {
    key: name,
    repoId: `r-${name}`,
    repoIds: [`r-${name}`],
    localRepoId: `r-${name}`,
    name,
    workspaceCount: 1,
    latestWorktreeId: null,
    hosts: [{ hostId: 'local', label: 'This Mac', count: 1 }],
    worktrees: [],
    lastActivityAt: NOW - 30 * DAY,
    working: 0,
    needsYou: 0,
    hasLead: false,
    ...over
  }
}

const ALL: TeamSidebarProjectFilter = { hostId: null, pinned: [] }

const names = (rows: readonly TeamSidebarProjectEntry[]): string[] => rows.map((row) => row.name)

describe('teamSidebarProjectList', () => {
  const entries = [
    project('zeta'),
    project('koombea-ci', { working: 1, lastActivityAt: NOW - 60_000 }),
    project('orca-oss', { working: 4, hasLead: true, lastActivityAt: NOW - 1_000 }),
    project('site', { lastActivityAt: NOW - 2 * DAY }),
    project('helpdesk', { needsYou: 1, lastActivityAt: NOW - 8 * DAY }),
    project('alpha', { lastActivityAt: 0 }),
    project('pinned-one', { lastActivityAt: NOW - 40 * DAY })
  ]

  it('groups Pinned, Active now, Recent, then Others by name', () => {
    const list = teamSidebarProjectList(entries, { ...ALL, pinned: ['pinned-one'] }, NOW)

    expect(names(list.body.pinned)).toEqual(['pinned-one'])
    // Why helpdesk first: a question waiting on the person comes before activity (ORCA-1783).
    expect(names(list.body.active)).toEqual(['helpdesk', 'orca-oss', 'koombea-ci'])
    expect(names(list.body.recent)).toEqual(['site'])
    expect(names(list.body.others)).toEqual(['alpha', 'zeta'])
    expect([list.shown, list.total, list.filtered]).toEqual([7, 7, false])
  })

  it('lists the projects that need the person first in every group', () => {
    const list = teamSidebarProjectList(
      [
        project('busy', { working: 2, lastActivityAt: NOW - 1_000 }),
        project('asks', { working: 1, needsYou: 2, lastActivityAt: NOW - 5 * DAY }),
        project('pin-quiet', { lastActivityAt: NOW - 1_000 }),
        project('pin-asks', { needsYou: 1, lastActivityAt: NOW - 9 * DAY })
      ],
      { ...ALL, pinned: ['pin-quiet', 'pin-asks'] },
      NOW
    )

    expect(names(list.body.active)).toEqual(['asks', 'busy'])
    expect(names(list.body.pinned)).toEqual(['pin-asks', 'pin-quiet'])
  })

  it('keeps only projects on the chosen host, still grouped', () => {
    const onM1 = [
      project('shared', {
        hosts: [
          { hostId: 'local', label: 'This Mac', count: 1 },
          { hostId: 'runtime:m1', label: 'm1', count: 2 }
        ]
      }),
      project('only-here')
    ]
    const list = teamSidebarProjectList(onM1, { ...ALL, hostId: 'runtime:m1' }, NOW)

    expect(names(list.body.others)).toEqual(['shared'])
    expect([list.shown, list.total, list.filtered]).toEqual([1, 2, true])
  })
})

describe('teamSidebarListedProjects', () => {
  it('leaves out the open project and those a lead row already opens', () => {
    const rows = [project('orca-oss'), project('tambora-web'), project('site'), project('zeta')]

    const listed = teamSidebarListedProjects(rows, 'orca-oss', new Set(['tambora-web']))

    expect(names(listed)).toEqual(['site', 'zeta'])
  })

  it('lists every project when no workspace is open, so each stays reachable', () => {
    const rows = [project('orca-oss'), project('site')]

    expect(names(teamSidebarListedProjects(rows, null, new Set()))).toEqual(['orca-oss', 'site'])
  })
})

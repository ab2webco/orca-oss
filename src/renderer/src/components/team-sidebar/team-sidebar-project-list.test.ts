import { describe, expect, it } from 'vitest'
import {
  TEAM_SIDEBAR_RECENT_MS,
  teamSidebarChipCounts,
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

const ALL: TeamSidebarProjectFilter = { chip: 'all', hostId: null, query: '', pinned: [] }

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

    expect(list.body.kind).toBe('groups')
    if (list.body.kind !== 'groups') {
      return
    }
    expect(names(list.body.pinned)).toEqual(['pinned-one'])
    // Why helpdesk: a question waiting on the person makes an old project active.
    expect(names(list.body.active)).toEqual(['orca-oss', 'koombea-ci', 'helpdesk'])
    expect(names(list.body.recent)).toEqual(['site'])
    expect(names(list.body.others)).toEqual(['alpha', 'zeta'])
    expect([list.shown, list.total, list.filtered]).toEqual([7, 7, false])
  })

  it('lists one flat list by activity for a chip other than All', () => {
    const active = teamSidebarProjectList(entries, { ...ALL, chip: 'active' }, NOW)
    const lead = teamSidebarProjectList(entries, { ...ALL, chip: 'lead' }, NOW)
    const recent = teamSidebarProjectList(entries, { ...ALL, chip: 'recent' }, NOW)

    expect(active.body).toEqual({ kind: 'flat', rows: expect.any(Array) })
    expect(active.body.kind === 'flat' && names(active.body.rows)).toEqual([
      'orca-oss',
      'koombea-ci',
      'helpdesk'
    ])
    expect(lead.body.kind === 'flat' && names(lead.body.rows)).toEqual(['orca-oss'])
    expect(recent.body.kind === 'flat' && names(recent.body.rows)).toEqual([
      'orca-oss',
      'koombea-ci',
      'site',
      'helpdesk'
    ])
    // Why: the owner's 'N of 55' heading while a filter is on.
    expect([active.shown, active.total, active.filtered]).toEqual([3, 7, true])
  })

  it('searches every project by name, whatever the chip', () => {
    const list = teamSidebarProjectList(entries, { ...ALL, chip: 'lead', query: ' KOOM ' }, NOW)

    expect(list.body.kind === 'flat' && names(list.body.rows)).toEqual(['koombea-ci'])
    expect(list.filtered).toBe(true)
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

    expect(list.body.kind).toBe('groups')
    expect([list.shown, list.total, list.filtered]).toEqual([1, 2, true])
  })
})

describe('teamSidebarChipCounts', () => {
  it('counts what each chip would list on the host', () => {
    const counts = teamSidebarChipCounts(
      [
        project('a', { working: 1, hasLead: true }),
        project('b', { lastActivityAt: NOW - DAY }),
        project('c')
      ],
      null,
      NOW
    )

    expect(counts).toEqual({ all: 3, active: 1, lead: 1, recent: 2 })
  })
})

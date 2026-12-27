import { describe, expect, it } from 'vitest'
import type { TeamHost, TeamMemberCard } from '../../../../shared/team-panel-model-types'
import {
  nextMemberNeedingYou,
  teamSidebarFollowOf,
  teamSidebarHostGroups,
  teamSidebarOpenQuestions,
  teamSidebarProjects,
  teamSidebarLeadBranch
} from './team-sidebar-model'

function member(paneKey: string, host: TeamHost, worktreeId: string | null = null): TeamMemberCard {
  return { paneKey, host, worktreeId, name: paneKey } as TeamMemberCard
}

const imac: TeamHost = { kind: 'remote', name: 'imac', environmentId: 'env-imac', reachable: true }
const m1: TeamHost = { kind: 'remote', name: 'm1', environmentId: 'env-m1', reachable: false }

describe('teamSidebarHostGroups', () => {
  it('puts this machine first, then remote hosts by name, keeping member order', () => {
    const groups = teamSidebarHostGroups(
      [member('a', m1), member('b', { kind: 'local' }), member('c', imac), member('d', m1)],
      'mac'
    )
    expect(groups.map((g) => [g.label, g.members.map((one) => one.paneKey)])).toEqual([
      ['mac', ['b']],
      ['imac', ['c']],
      ['m1', ['a', 'd']]
    ])
  })

  it('marks an unreachable remote host, never the local one', () => {
    const groups = teamSidebarHostGroups([member('a', m1), member('b', { kind: 'local' })], 'mac')
    expect(groups.map((g) => g.reachable)).toEqual([true, false])
  })

  it('keys remote hosts by environment so two hosts with one name stay apart', () => {
    const twin: TeamHost = { kind: 'remote', name: 'imac', environmentId: 'env-2', reachable: true }
    expect(teamSidebarHostGroups([member('a', imac), member('b', twin)], 'mac')).toHaveLength(2)
  })

  it('returns no groups for no members', () => {
    expect(teamSidebarHostGroups([], 'mac')).toEqual([])
  })
})

describe('teamSidebarOpenQuestions', () => {
  it('keeps only questions still waiting: no answer and not withdrawn', () => {
    const open = teamSidebarOpenQuestions([
      { id: 'q1', answer: null },
      { id: 'q2', answer: { at: 'x' } },
      { id: 'q3', answer: null, withdrawn: { at: 'y' } }
    ] as never)
    expect(open.map((one) => one.id)).toEqual(['q1'])
  })
})

describe('teamSidebarProjects', () => {
  const local = { hostId: 'local', hostLabel: 'This computer', local: true }
  const m1 = { hostId: 'runtime:m1', hostLabel: 'm1', local: false }
  const imac = { hostId: 'runtime:imac', hostLabel: 'imac', local: false }

  it('lists one row per repo with its workspace count and most recent workspace', () => {
    const projects = teamSidebarProjects(
      [
        { id: 'r1', displayName: 'orca-oss', ...local },
        { id: 'r2', displayName: 'site', ...local }
      ],
      {
        r1: [
          { id: 'w1', lastActivityAt: 10 },
          { id: 'w2', lastActivityAt: 30 }
        ]
      }
    )
    expect(projects).toEqual([
      {
        key: 'orca-oss',
        repoId: 'r1',
        repoIds: ['r1'],
        localRepoId: 'r1',
        name: 'orca-oss',
        workspaceCount: 2,
        latestWorktreeId: 'w2',
        hosts: [{ hostId: 'local', label: 'This computer', count: 2 }],
        worktrees: [
          { id: 'w1', hostId: 'local' },
          { id: 'w2', hostId: 'local' }
        ],
        lastActivityAt: 30
      },
      {
        key: 'site',
        repoId: 'r2',
        repoIds: ['r2'],
        localRepoId: 'r2',
        name: 'site',
        workspaceCount: 0,
        latestWorktreeId: null,
        hosts: [{ hostId: 'local', label: 'This computer', count: 0 }],
        worktrees: [],
        lastActivityAt: 0
      }
    ])
  })

  it('folds the same project on several hosts into one row with a label per host', () => {
    const [project] = teamSidebarProjects(
      [
        { id: 'r-m1', displayName: 'orca-oss', ...m1 },
        { id: 'r-local', displayName: 'orca-oss', ...local },
        { id: 'r-imac', displayName: 'orca-oss', ...imac }
      ],
      {
        'r-m1': [{ id: 'm1-a', lastActivityAt: 90 }],
        'r-local': [
          { id: 'l-a', lastActivityAt: 10 },
          { id: 'l-b', lastActivityAt: 20 }
        ],
        'r-imac': []
      }
    )
    expect(project.workspaceCount).toBe(3)
    expect(project.repoIds).toEqual(['r-m1', 'r-local', 'r-imac'])
    expect(project.hosts).toEqual([
      { hostId: 'local', label: 'This computer', count: 2 },
      { hostId: 'runtime:m1', label: 'm1', count: 1 },
      { hostId: 'runtime:imac', label: 'imac', count: 0 }
    ])
    expect(project.lastActivityAt).toBe(90)
    // Why this computer's: a click opens work here before work on a remote host, even an older one.
    expect([project.repoId, project.latestWorktreeId]).toEqual(['r-local', 'l-b'])
  })

  it('opens the newest remote workspace when this computer has none', () => {
    const [project] = teamSidebarProjects(
      [
        { id: 'r-local', displayName: 'site', ...local },
        { id: 'r-m1', displayName: 'site', ...m1 },
        { id: 'r-imac', displayName: 'site', ...imac }
      ],
      {
        'r-m1': [{ id: 'm1-a', lastActivityAt: 5 }],
        'r-imac': [{ id: 'imac-a', lastActivityAt: 50 }]
      }
    )
    expect([project.repoId, project.latestWorktreeId]).toEqual(['r-imac', 'imac-a'])
  })

  it('names this computer first when the project is set up here, even with no workspace', () => {
    const [here, elsewhere] = teamSidebarProjects(
      [
        { id: 'r-m1', displayName: 'miku-bot', ...m1 },
        { id: 'r-local', displayName: 'miku-bot', ...local },
        { id: 'r-imac', displayName: 'site', ...imac }
      ],
      { 'r-m1': [{ id: 'm1-a', lastActivityAt: 5 }] }
    )
    expect(here.hosts.map((host) => host.label)).toEqual(['This computer', 'm1'])
    expect(here.localRepoId).toBe('r-local')
    // Why null: the row offers to add a project this computer does not hold (ORCA-1808).
    expect(elsewhere.localRepoId).toBeNull()
  })
})

describe('teamSidebarFollowOf', () => {
  it("opens the Team panel on the lead, on its worktree, with the lead's own pane focused", () => {
    expect(teamSidebarFollowOf({ kind: 'lead', paneKey: 'L', worktreeId: 'w1' })).toEqual({
      worktreeId: 'w1',
      rightTab: 'agent',
      focusPaneKey: 'L'
    })
  })

  it('opens the Team panel with the member card focused, on its worktree', () => {
    expect(teamSidebarFollowOf({ kind: 'member', paneKey: 'M', worktreeId: 'w2' })).toEqual({
      worktreeId: 'w2',
      rightTab: 'agent',
      focusPaneKey: 'M'
    })
  })

  it('opens the Explorer on a project, on its latest workspace', () => {
    expect(teamSidebarFollowOf({ kind: 'project', repoId: 'r1', worktreeId: 'w3' })).toEqual({
      worktreeId: 'w3',
      rightTab: 'explorer',
      focusPaneKey: null
    })
  })
})

describe('nextMemberNeedingYou', () => {
  const m = (
    paneKey: string,
    needsYou: boolean,
    status: TeamMemberCard['status'] = 'working'
  ): Pick<TeamMemberCard, 'paneKey' | 'needsYou' | 'status'> => ({ paneKey, needsYou, status })
  const members = [m('a', false), m('b', true), m('c', false, 'attention'), m('d', true)]

  it('cycles through the members that need you, after the selected one, and wraps', () => {
    expect(nextMemberNeedingYou(members, null)).toBe('b')
    expect(nextMemberNeedingYou(members, 'b')).toBe('c')
    expect(nextMemberNeedingYou(members, 'c')).toBe('d')
    expect(nextMemberNeedingYou(members, 'd')).toBe('b')
    expect(nextMemberNeedingYou(members, 'a')).toBe('b')
  })

  it('returns null when no member needs you', () => {
    expect(nextMemberNeedingYou([m('a', false)], null)).toBeNull()
  })
})

describe('teamSidebarLeadBranch', () => {
  it('names the branch only when the lead works off the main checkout', () => {
    expect(teamSidebarLeadBranch('main', true)).toBeNull()
    expect(teamSidebarLeadBranch('fix-sidebar', true)).toBeNull()
    expect(teamSidebarLeadBranch('fix-sidebar', false)).toBe('fix-sidebar')
    expect(teamSidebarLeadBranch('main', false)).toBe('main')
    expect(teamSidebarLeadBranch(null, false)).toBeNull()
  })

  it('judges a checkout this window does not hold by its branch name', () => {
    expect(teamSidebarLeadBranch('main', null)).toBeNull()
    expect(teamSidebarLeadBranch('master', null)).toBeNull()
    expect(teamSidebarLeadBranch('fix-sidebar', null)).toBe('fix-sidebar')
  })
})

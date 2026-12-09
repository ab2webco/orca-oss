import { describe, expect, it } from 'vitest'
import type { TeamHost, TeamMemberCard } from '../../../../shared/team-panel-model-types'
import {
  teamSidebarFollowOf,
  teamSidebarHostGroups,
  teamSidebarOpenQuestions,
  teamSidebarProjects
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
  it('lists repos in order with their workspace count and most recent workspace', () => {
    const projects = teamSidebarProjects(
      [
        { id: 'r1', displayName: 'orca-oss' },
        { id: 'r2', displayName: 'site' }
      ],
      {
        r1: [
          { id: 'w1', lastActivityAt: 10 },
          { id: 'w2', lastActivityAt: 30 }
        ]
      }
    )
    expect(projects).toEqual([
      { repoId: 'r1', name: 'orca-oss', workspaceCount: 2, latestWorktreeId: 'w2' },
      { repoId: 'r2', name: 'site', workspaceCount: 0, latestWorktreeId: null }
    ])
  })
})

describe('teamSidebarFollowOf', () => {
  it('opens the Team panel on the lead, on its worktree', () => {
    expect(teamSidebarFollowOf({ kind: 'lead', paneKey: 'L', worktreeId: 'w1' })).toEqual({
      worktreeId: 'w1',
      rightTab: 'team',
      focusPaneKey: null
    })
  })

  it('opens the Team panel with the member card focused, on its worktree', () => {
    expect(teamSidebarFollowOf({ kind: 'member', paneKey: 'M', worktreeId: 'w2' })).toEqual({
      worktreeId: 'w2',
      rightTab: 'team',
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

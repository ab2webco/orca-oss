import { describe, expect, it } from 'vitest'
import type { GameOwnerQuestion } from '../../../../shared/orchestrator-game-owner-questions'
import type { GameOwnerQuestionHost } from '@/components/game-inbox/game-owner-questions-across-hosts'
import type { TeamSidebarLeadRow } from './team-sidebar-leads'
import {
  teamsHomeCounts,
  teamsHomeQuestionGroups,
  teamsHomeQuestionsByProject,
  teamsHomeTeams,
  teamsHomeWithOpenTeam
} from './teams-home-model'

function question(id: string, askedAt: string): GameOwnerQuestion {
  return { id, ticket: null, question: id, options: [], context: null, askedAt, answer: null }
}

function lead(
  key: string,
  projectName: string,
  hostId: string,
  team: TeamSidebarLeadRow['team']
): TeamSidebarLeadRow {
  return {
    key,
    hostId,
    handle: key,
    paneKey: null,
    worktreeId: `wt-${key}`,
    label: null,
    projectName,
    hostLabel: null,
    since: null,
    unproven: false,
    current: false,
    team
  } as TeamSidebarLeadRow
}

const HOSTS: GameOwnerQuestionHost[] = [
  {
    environmentId: null,
    status: 'ok',
    projects: [
      {
        repoId: 'r-orca',
        repoName: 'orca-oss',
        worktreeId: 'wt-orca',
        questions: [question('oq_late', '2026-12-16T12:00:00Z')]
      },
      { repoId: 'r-quiet', repoName: 'quiet', worktreeId: 'wt-quiet', questions: [] }
    ]
  },
  {
    environmentId: 'env-mini',
    status: 'ok',
    projects: [
      {
        repoId: 'r-cin',
        repoName: 'cineco',
        worktreeId: 'wt-cin',
        questions: [
          question('oq_second', '2026-12-16T11:00:00Z'),
          question('oq_first', '2026-12-16T09:00:00Z')
        ]
      }
    ]
  }
]

describe('All teams: Needs you across hosts', () => {
  it('lists every host’s waiting projects as one list, the one waiting longest first', () => {
    const groups = teamsHomeQuestionGroups(HOSTS)
    expect(groups.map((group) => [group.project, group.environmentId])).toEqual([
      ['cineco', 'env-mini'],
      ['orca-oss', null]
    ])
    expect(groups[0]!.questions.map((one) => one.id)).toEqual(['oq_first', 'oq_second'])
    expect(groups[0]!.worktreeId).toBe('wt-cin')
  })

  it('keeps the same project on two hosts apart, since each host answers its own', () => {
    const both = teamsHomeQuestionGroups([
      HOSTS[0]!,
      {
        environmentId: 'env-imac',
        status: 'ok',
        projects: [
          {
            repoId: 'r-orca',
            repoName: 'orca-oss',
            worktreeId: 'wt-imac',
            questions: [question('oq_imac', '2026-12-16T13:00:00Z')]
          }
        ]
      }
    ])
    expect(new Set(both.map((group) => group.key)).size).toBe(2)
    expect(teamsHomeQuestionsByProject(both).get('orca-oss')).toBe(2)
  })
})

describe('All teams: the teams', () => {
  const rows = [
    lead('a', 'alpha', 'local', { members: 3, working: 0, waiting: 0 }),
    lead('b', 'beta', 'runtime:env-mini', { members: 2, working: 2, waiting: 0 }),
    lead('c', 'cineco', 'runtime:env-mini', { members: 1, working: 0, waiting: 0 })
  ]

  it('puts a team waiting on the person first, then the busiest, then by name', () => {
    const order = teamsHomeTeams(rows, new Map([['cineco', 1]])).map((row) => row.projectName)
    expect(order).toEqual(['cineco', 'beta', 'alpha'])
  })

  it('counts teams, members, who works now and on how many hosts', () => {
    expect(teamsHomeCounts(rows)).toEqual({ teams: 3, members: 6, working: 2, hosts: 2 })
    expect(teamsHomeCounts([])).toEqual({ teams: 0, members: 0, working: 0, hosts: 0 })
  })
})

describe('All teams: the open team', () => {
  it('takes its counts from the open team’s cards and leaves the other teams as their hosts count', () => {
    const rows = [
      { ...lead('a', 'alpha', 'local', { members: 0, working: 0, waiting: 0 }), current: true },
      lead('b', 'beta', 'runtime:env-mini', { members: 2, working: 2, waiting: 0 })
    ]
    const next = teamsHomeWithOpenTeam(rows, [{ status: 'working' }, { status: 'idle' }])
    expect(next.map((row) => row.team)).toEqual([
      { members: 2, working: 1, waiting: 0 },
      { members: 2, working: 2, waiting: 0 }
    ])
    expect(teamsHomeWithOpenTeam(rows, null)).toEqual(rows)
  })
})

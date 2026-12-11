import { describe, expect, it } from 'vitest'
import type { GameOwnerQuestionProject } from '../../../src/shared/orchestrator-game-owner-questions'
import { leader, member, NOW } from '../team-drawer/team-sheet-render-fixtures'
import {
  hostAskCountOf,
  hostLeadEntriesOf,
  hostNeedsYouOf,
  hostQuestionIdOfMember
} from './host-team-model'

const leadState = (name: string, worktreeId: string, agents: unknown[]) => ({
  role: 'lead',
  lead: { autostart: false, cap: 4, agent: 'claude' },
  leadName: name,
  worktree: { id: worktreeId },
  // Why the leader: the host lists the lead's own pane among its agents, and its card comes from it.
  agents: [leader, ...agents]
})

const caller = (worktreeId: string, pane: string) => ({
  worktreeId,
  terminalHandle: `term-${pane}`,
  paneKey: pane
})

const question = (id: string, ticket: string, askedAt: string) => ({
  id,
  ticket,
  question: `Question ${id}?`,
  options: ['Yes', 'No'],
  context: null,
  askedAt,
  answer: null
})

describe('hostLeadEntriesOf', () => {
  it('keeps each lead with its team, project and terminal', () => {
    const entries = hostLeadEntriesOf(
      [
        {
          caller: caller('web::/a', 'tab-1:a'),
          project: 'web',
          state: leadState('Castillo', 'web::/a', [
            member('m1', 'Alex', 'working'),
            member('m2', 'Nova', 'idle'),
            member('m3', 'Juno', 'working')
          ])
        }
      ],
      [],
      NOW
    )

    expect(entries).toHaveLength(1)
    expect(entries[0]).toMatchObject({
      key: 'tab-1:a',
      project: 'web',
      caller: { terminalHandle: 'term-tab-1:a' },
      lead: { name: 'Castillo' }
    })
    expect(entries[0]?.view.members.map((one) => one.name)).toEqual(['Alex', 'Juno', 'Nova'])
  })

  it('puts a lead whose member waits on you before one that does not, else keeps host order', () => {
    const entries = hostLeadEntriesOf(
      [
        {
          caller: caller('web::/a', 'tab-1:a'),
          project: 'web',
          state: leadState('Quiet', 'web::/a', [member('m1', 'Alex', 'working')])
        },
        {
          caller: caller('api::/b', 'tab-2:b'),
          project: 'api',
          state: leadState('Asking', 'api::/b', [member('m2', 'Nova', 'waiting')])
        },
        {
          caller: caller('cli::/c', 'tab-3:c'),
          project: 'cli',
          state: leadState('Later', 'cli::/c', [])
        }
      ],
      [],
      NOW
    )

    expect(entries.map((one) => one.lead.name)).toEqual(['Asking', 'Quiet', 'Later'])
  })

  it('marks the member whose ticket has an open owner question of its own repo', () => {
    const projects: GameOwnerQuestionProject[] = [
      {
        repoId: 'web',
        repoName: 'web',
        worktreeId: 'web::/a',
        questions: [question('q1', 'ORCA-7', '2026-12-09T10:00:00Z')]
      }
    ]
    const entries = hostLeadEntriesOf(
      [
        {
          caller: caller('web::/a', 'tab-1:a'),
          project: 'web',
          state: leadState('Castillo', 'web::/a', [
            member('m1', 'ORCA-7 asker', 'working', {
              workItem: {
                provider: 'plane',
                identifier: 'ORCA-7',
                title: 't',
                url: 'u',
                status: 'In Progress',
                statusGroup: 'started'
              }
            })
          ])
        }
      ],
      projects,
      NOW
    )

    expect(entries[0]?.lead.ownerAsk).toEqual({ ticket: 'ORCA-7' })
    expect(entries[0]?.view.members[0]?.needsYou).toBe(true)
  })

  it("counts asks as the lead's Team sheet does: each question, plus waiting members without one", () => {
    const projects = [
      {
        repoId: 'web',
        repoName: 'web',
        worktreeId: 'web::/a',
        // q2 is the lead's own question: no member works on ORCA-99, and it still waits on you.
        questions: [
          question('q1', 'ORCA-7', '2026-12-09T10:00:00Z'),
          question('q2', 'ORCA-99', '2026-12-09T11:00:00Z')
        ]
      }
    ]
    const ticketed = (id: string) => ({
      workItem: {
        provider: 'plane',
        identifier: id,
        title: 't',
        url: 'u',
        status: 'In Progress',
        statusGroup: 'started'
      }
    })
    const entries = hostLeadEntriesOf(
      [
        {
          caller: caller('web::/a', 'tab-1:a'),
          project: 'web',
          state: leadState('Castillo', 'web::/a', [
            member('m1', 'Asks and waits', 'waiting', ticketed('ORCA-7')),
            member('m2', 'Waits only', 'waiting', ticketed('ORCA-8')),
            member('m3', 'Works', 'working', ticketed('ORCA-9'))
          ])
        }
      ],
      projects,
      NOW
    )

    expect(entries[0]?.waiting).toEqual(['Waits only'])
    expect(hostAskCountOf(entries, hostNeedsYouOf(projects))).toBe(3)
  })

  it('leaves out a pane that is not a lead with a team, so no empty row shows', () => {
    const noLeaderPane = { ...leadState('Ghost', 'web::/c', []), agents: [] }
    const entries = hostLeadEntriesOf(
      [
        { caller: caller('web::/a', 'tab-1:a'), project: null, state: { role: 'member' } },
        { caller: caller('web::/b', 'tab-1:b'), project: null, state: null },
        { caller: caller('web::/c', 'tab-1:c'), project: null, state: noLeaderPane }
      ],
      [],
      NOW
    )

    expect(entries).toEqual([])
  })
})

describe('hostNeedsYouOf', () => {
  it('lists every open question across projects, the longest waiting first, with what answers it', () => {
    const items = hostNeedsYouOf([
      {
        repoId: 'web',
        repoName: 'web',
        worktreeId: 'web::/a',
        questions: [question('new', 'ORCA-2', '2026-12-09T12:00:00Z')]
      },
      {
        repoId: 'api',
        repoName: 'api',
        worktreeId: null,
        questions: [question('old', 'ORCA-1', '2026-12-09T08:00:00Z')]
      }
    ])

    expect(items.map((one) => [one.question.id, one.repoName, one.worktreeId])).toEqual([
      ['old', 'api', null],
      ['new', 'web', 'web::/a']
    ])
  })
})

describe('hostAskCountOf', () => {
  it('counts each question once across leads, plus each waiting member without one', () => {
    const entries = [{ waiting: ['Nova'] }, { waiting: ['Kiro', 'Juno'] }] as never
    const needsYou = [{ question: question('q1', 'ORCA-1', 'x') }] as never

    expect(hostAskCountOf(entries, needsYou)).toBe(4)
  })
})

describe('hostQuestionIdOfMember', () => {
  const items = [
    { question: question('q1', 'ORCA-1', 'x'), repoName: 'web', worktreeId: 'web::/a' },
    { question: question('q2', 'ORCA-2', 'y'), repoName: 'web', worktreeId: 'web::/a' }
  ]

  it('finds the open question a waiting member asked, by its ticket, and none for a member who asked none', () => {
    expect(hostQuestionIdOfMember(items, { ticket: 'ORCA-2' })).toBe('q2')
    expect(hostQuestionIdOfMember(items, { ticket: 'ORCA-3' })).toBeNull()
    expect(hostQuestionIdOfMember(items, { ticket: null })).toBeNull()
  })
})

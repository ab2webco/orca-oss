import { describe, expect, it } from 'vitest'
import type { GameOwnerQuestionProject } from '../../../src/shared/orchestrator-game-owner-questions'
import { leader, member, NOW } from '../team-drawer/team-sheet-render-fixtures'
import { hostLeadEntriesOf } from './host-team-model'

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

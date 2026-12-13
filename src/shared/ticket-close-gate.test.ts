import { describe, expect, it } from 'vitest'
import {
  isClosingStateGroup,
  textNamesTicket,
  ticketCloseBlockersOf,
  ticketCloseRefusalText,
  type TicketCloseInput
} from './ticket-close-gate'
import type { GameAgent, GameReview } from './orchestrator-game-state'
import type { GameOwnerQuestion } from './orchestrator-game-owner-questions'

const review = (state: GameReview['state'], number = 7): GameReview => ({
  provider: 'github',
  number,
  title: `feat: x (ORCA-12)`,
  url: `https://github.com/o/r/pull/${number}`,
  state,
  ci: 'success'
})

const member = (overrides: Partial<GameAgent> = {}): GameAgent => ({
  paneKey: 'p1',
  displayName: 'ORCA-12 Close gate',
  agentType: 'claude',
  state: 'idle',
  toolName: null,
  isLeader: false,
  isMember: true,
  terminalHandle: 'term_1',
  ...overrides
})

const team = (overrides: Partial<TicketCloseInput> = {}): TicketCloseInput => ({
  agents: [],
  ...overrides
})

const question = (tickets: string[]): GameOwnerQuestion => ({
  id: 'oq_1',
  ticket: tickets[0],
  tickets,
  question: 'Ship it?',
  options: [],
  context: null,
  askedAt: '2026-12-09T10:00:00Z',
  answer: null
})

describe('ticket close gate (ORCA-1667)', () => {
  it('closes only into the completed and cancelled groups', () => {
    expect(['completed', 'cancelled'].map(isClosingStateGroup)).toEqual([true, true])
    expect(['backlog', 'unstarted', 'started'].map(isClosingStateGroup)).toEqual([
      false,
      false,
      false
    ])
  })

  it('names a ticket among others in a title, never a longer id', () => {
    expect(textNamesTicket('fix(cli): a and b (ORCA-12, ORCA-30)', 'ORCA-12')).toBe(true)
    expect(textNamesTicket('fix: other (ORCA-120)', 'ORCA-12')).toBe(false)
    expect(textNamesTicket('fabolivark/orca-12', 'ORCA-12')).toBe(true)
  })

  it('holds a ticket whose member is working or whose PR is open', () => {
    const blockers = ticketCloseBlockersOf(
      team({ agents: [member({ state: 'working', review: review('open') })] }),
      'orca-12'
    )
    expect(blockers.map((one) => one.kind)).toEqual(['pr', 'member'])
    expect(blockers[0].text).toBe('PR #7 is open: https://github.com/o/r/pull/7')
    expect(blockers[1].text).toBe('member ORCA-12 Close gate is working and has not finished')
  })

  it('lets a merged member close its ticket while the ticket is still In Progress', () => {
    const merged = member({
      review: review('merged'),
      workItem: {
        provider: 'plane',
        identifier: 'ORCA-12',
        title: 'x',
        url: 'https://plane/x',
        status: 'In Progress',
        statusGroup: 'in_progress'
      }
    })
    expect(ticketCloseBlockersOf(team({ agents: [merged] }), 'ORCA-12')).toEqual([])
  })

  it('holds a ticket while its reviewer member works on it', () => {
    const reviewer = member({ displayName: 'ORCA-12-review', state: 'working' })
    expect(ticketCloseBlockersOf(team({ agents: [reviewer] }), 'ORCA-12')).toHaveLength(1)
  })

  it("ignores another ticket's member and the lead", () => {
    const other = member({ displayName: 'ORCA-120 Other', state: 'working' })
    const lead = member({ isLeader: true, displayName: 'ORCA-12 lead', state: 'working' })
    expect(ticketCloseBlockersOf(team({ agents: [other, lead] }), 'ORCA-12')).toEqual([])
  })

  it('holds a ticket whose freed member left a PR in the open list or the merge queue', () => {
    const blockers = ticketCloseBlockersOf(
      team({
        project: {
          reviews: {
            provider: 'github',
            total: 2,
            url: null,
            items: [
              { id: '9', title: 'feat: gate (ORCA-12)', url: 'https://github.com/o/r/pull/9' },
              { id: '10', title: 'feat: other (ORCA-13)', url: 'https://github.com/o/r/pull/10' }
            ]
          },
          todo: null,
          queue: {
            provider: 'github',
            entries: [
              {
                id: '11',
                title: 'fix: tail (ORCA-12)',
                url: 'https://github.com/o/r/pull/11',
                position: 1,
                state: 'checks',
                since: null
              }
            ]
          }
        }
      }),
      'ORCA-12'
    )
    expect(blockers.map((one) => one.text)).toEqual([
      'PR "feat: gate (ORCA-12)" is open: https://github.com/o/r/pull/9',
      'PR "fix: tail (ORCA-12)" is in the merge queue: https://github.com/o/r/pull/11'
    ])
  })

  it("holds a member's own ticket from the member's state, which lists no fleet", () => {
    const own = team({
      role: 'member',
      agents: [member({ isLeader: true, isMember: undefined, state: 'working' })],
      worktree: { id: 'wt', path: '/w', branch: 'bo/orca-12', displayName: 'orca-12' },
      review: review('draft', 9)
    })
    expect(ticketCloseBlockersOf(own, 'ORCA-12')).toEqual([
      { kind: 'pr', text: 'PR #9 is draft: https://github.com/o/r/pull/9' },
      { kind: 'member', text: "this session is ORCA-12's member and is still running" }
    ])
    expect(ticketCloseBlockersOf(own, 'ORCA-13')).toEqual([])
  })

  it("never counts the lead's own worktree as a member", () => {
    const lead = team({
      role: 'lead',
      worktree: { id: 'wt', path: '/w', branch: 'bo/orca-12', displayName: 'orca-12' }
    })
    expect(ticketCloseBlockersOf(lead, 'ORCA-12')).toEqual([])
  })

  it('holds a ticket with a member queued to start', () => {
    const blockers = ticketCloseBlockersOf(
      team({
        queuedMembers: [{ ticket: 'ORCA-12', name: 'Pip', position: 1, waitingOn: 'ORCA-9 setup' }]
      }),
      'ORCA-12'
    )
    expect(blockers).toEqual([
      { kind: 'member', text: 'member Pip is queued to start, waiting on ORCA-9 setup' }
    ])
  })

  it("holds a ticket while its member waits on the lead or the person's answer", () => {
    const blockers = ticketCloseBlockersOf(
      team({
        inboxes: [
          {
            key: 'lead',
            unread: 1,
            last: null,
            waiting: [{ id: 'm1', from: 'ORCA-12', subject: 'Which API?', at: '2026-12-09' }]
          }
        ],
        ownerQuestions: [question(['ORCA-30', 'ORCA-12']), question(['ORCA-31'])]
      }),
      'ORCA-12'
    )
    expect(blockers).toEqual([
      { kind: 'wait', text: `its member waits on the lead's answer to "Which API?"` },
      { kind: 'wait', text: 'owner question oq_1 is not answered: Ship it?' }
    ])
  })

  it('says what holds the ticket and how to close it anyway', () => {
    expect(
      ticketCloseRefusalText('ORCA-12', 'Done', [{ kind: 'pr', text: 'PR #7 is open: u' }])
    ).toBe(
      [
        'Orca will not move ORCA-12 to Done: it still has open work.',
        '- PR #7 is open: u',
        'Finish or free that work first, or pass --force --reason "<why>" to close it anyway; the reason goes to the decision log.'
      ].join('\n')
    )
  })
})

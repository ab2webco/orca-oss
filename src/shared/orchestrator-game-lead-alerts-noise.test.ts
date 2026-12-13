import { describe, expect, it } from 'vitest'

import {
  emptyGameLeadAlertMemory,
  gameLeadAlertsOf,
  type GameLeadAlertInput
} from './orchestrator-game-lead-alerts'
import { DEFAULT_GAME_LEAD } from './orchestrator-game-lead'
import type { GameProjectList } from './orchestrator-game-project-work'
import type { GameMemberSteward, GameStewardDecision } from './orchestrator-game-member-steward'
import type { GameAgent } from './orchestrator-game-state'

/** ORCA-1700: lines the 2026-12-10 lead got that asked nothing of it. */

const NOW = Date.parse('2026-12-11T02:11:18Z')

const member = (ticket: string, overrides: Partial<GameAgent> = {}): GameAgent => ({
  paneKey: `p-${ticket}`,
  displayName: `${ticket} work`,
  agentType: 'claude',
  state: 'idle',
  toolName: null,
  isLeader: false,
  isMember: true,
  terminalHandle: `term_${ticket}`,
  ...overrides
})

// The fleet's BRANCH as the lead saw it: the member's worktree switched to each fix's branch.
const onBranch = (branch: string): Partial<GameAgent> => ({
  worktree: { id: 'wt-1669', branch: `refs/heads/${branch}`, displayName: 'orca-1669' }
})

const openPrs = (heads: string[]): GameProjectList => ({
  provider: 'github',
  total: heads.length,
  url: null,
  items: [
    {
      id: '#1834',
      title:
        'fix(tasks): the Plane project is saved for resume only after Tasks seeded it (ORCA-1688)',
      url: 'https://github.com/o/r/pull/1834'
    }
  ],
  heads
})

const stateOf = (
  agents: GameAgent[],
  more: Partial<GameLeadAlertInput> = {}
): GameLeadAlertInput => ({
  agents,
  lead: { ...DEFAULT_GAME_LEAD, cap: 6 },
  project: { reviews: null, todo: null, queue: { provider: 'github', entries: [] } },
  ...more
})

const linesOf = (state: GameLeadAlertInput) =>
  gameLeadAlertsOf(state, emptyGameLeadAlertMemory(), NOW)
    .filter((one) => !one.quiet)
    .map((one) => one.line)

describe('idle with no PR: a PR open on the branch the member has checked out (ORCA-1700)', () => {
  it('stays quiet while an open PR heads that branch, whatever ticket its title names', () => {
    const idle = member('ORCA-1669', onBranch('fabolivark/orca-1688-plane-board-e2e'))
    const project = {
      reviews: openPrs([
        'fabolivark/orca-1699-keep-control-slow-commit',
        'fabolivark/orca-1688-plane-board-e2e'
      ]),
      todo: null,
      queue: { provider: 'github' as const, entries: [] }
    }
    expect(linesOf(stateOf([idle], { project }))).toEqual([])
  })

  it('still alerts when no open PR heads the branch', () => {
    const idle = member('ORCA-1669', onBranch('fabolivark/orca-1698-mcp-settings'))
    const project = {
      reviews: openPrs(['fabolivark/orca-1688-plane-board-e2e']),
      todo: null,
      queue: { provider: 'github' as const, entries: [] }
    }
    expect(linesOf(stateOf([idle], { project }))).toEqual([
      'ORCA-1669 idle with no PR (none for refs/heads/fabolivark/orca-1698-mcp-settings, none naming ORCA-1669 in open PRs or merge queue): push'
    ])
  })
})

describe('idle with no PR: a member whose message waits on the lead (ORCA-1700)', () => {
  const waiting = (from: string, at: string) => [
    {
      key: 'lead',
      unread: 1,
      last: null,
      waiting: [{ id: 'relay_4900a07aff7d', from, subject: 'Refused capability', at }]
    }
  ]

  it('says nothing before the reply budget: the report line already brought the message', () => {
    const idle = member('ORCA-1669', onBranch('fabolivark/orca-1698-mcp-settings'))
    expect(
      linesOf(stateOf([idle], { inboxes: waiting('ORCA-1669', '2026-12-11 02:10:50') }))
    ).toEqual([])
  })

  it('alerts once the wait passes the budget, as waiting on the lead', () => {
    const idle = member('ORCA-1669', onBranch('fabolivark/orca-1698-mcp-settings'))
    expect(
      linesOf(stateOf([idle], { inboxes: waiting('ORCA-1669', '2026-12-11 01:55:00') }))
    ).toEqual([
      'ORCA-1669 waiting on you 16m, no reply threads it: "Refused capability". Answer it: orca orchestration reply --id relay_4900a07aff7d'
    ])
  })
})

describe('steward moves stay off the lead watch (ORCA-1700)', () => {
  it('names no member whose steward left the plan: the steward acts on it and logs it', () => {
    const coldCache: GameStewardDecision = {
      at: NOW - 60_000,
      moment: 'cold',
      phase: 'implement',
      from: { model: 'claude-opus-5-5', effort: 'high' },
      to: { model: 'claude-opus-5-5', effort: 'xhigh' },
      applied: true,
      source: 'haiku',
      why: 'the cache went cold'
    }
    const steward: GameMemberSteward = {
      session: 's1',
      ticket: 'ORCA-1669',
      model: 'claude-opus-5-5',
      effort: 'xhigh',
      phase: 'implement',
      plan: 'plan',
      standDown: null,
      pinned: { model: false, effort: false },
      stepsSeen: 3,
      decisions: [coldCache]
    }
    const working = member('ORCA-1669', { state: 'working', steward })
    expect(linesOf(stateOf([working]))).toEqual([])
  })
})

describe('a PR that moved past the head the member read (ORCA-1700)', () => {
  const pr = (headSha: string, ci: 'failure' | 'success') => ({
    provider: 'github' as const,
    number: 1850,
    title: 'x',
    url: 'https://github.com/o/r/pull/1850',
    state: 'open' as const,
    ci,
    headSha,
    mergeState: 'blocked' as const,
    ...(ci === 'success'
      ? { ready: { verdict: 'ready' as const, why: 'PR #1850 ready to merge: CI green' } }
      : {})
  })
  const listAt = (sha: string) => ({
    provider: 'github',
    total: 1,
    url: null,
    items: [],
    headShas: { 'https://github.com/o/r/pull/1850': sha }
  })
  const withReview = (review: ReturnType<typeof pr>, listed: string) =>
    stateOf([member('ORCA-9', { state: 'working', review })], {
      project: { reviews: listAt(listed), todo: null }
    })

  it('names no red CI or ready line for the old head, and does at the current one', () => {
    expect(linesOf(withReview(pr('old', 'failure'), 'new'))).toEqual([])
    expect(linesOf(withReview(pr('old', 'success'), 'new'))).toEqual([])
    expect(linesOf(withReview(pr('new', 'failure'), 'new'))).toHaveLength(1)
    expect(linesOf(withReview(pr('new', 'success'), 'new'))).toHaveLength(1)
  })
})

describe('the merged line follows the ticket after the merge (ORCA-1700)', () => {
  const merged = (status: string, group: 'review' | 'in_progress' | 'done') =>
    stateOf([
      member('ORCA-9', {
        state: 'done',
        review: {
          provider: 'github',
          number: 7,
          title: 'x',
          url: 'https://github.com/o/r/pull/7',
          state: 'merged',
          ci: 'success'
        },
        workItem: {
          provider: 'plane',
          identifier: 'ORCA-9',
          title: 't',
          url: 'u',
          status,
          statusGroup: group
        }
      })
    ])

  it('keeps a member whose merged ticket waits in a QA state, and says so', () => {
    const [line] = linesOf(merged('Pending for Deployment', 'review'))
    expect(line).toContain('ticket is Pending for Deployment, a step after the merge')
    expect(line).not.toContain('ticket to done')
  })

  it('still asks for the done move while the ticket is in progress', () => {
    expect(linesOf(merged('In Progress', 'in_progress'))[0]).toContain(
      'ticket to done with a comment'
    )
  })

  it('does not ask for a done move that is already made', () => {
    expect(linesOf(merged('Done', 'done'))[0]).toContain('ticket already done')
  })
})

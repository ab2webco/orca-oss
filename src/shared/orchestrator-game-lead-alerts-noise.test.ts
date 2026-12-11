import { describe, expect, it } from 'vitest'

import {
  emptyGameLeadAlertMemory,
  gameLeadAlertsOf,
  type GameLeadAlertInput
} from './orchestrator-game-lead-alerts'
import { DEFAULT_GAME_LEAD } from './orchestrator-game-lead'
import type { GameProjectList } from './orchestrator-game-project-work'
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

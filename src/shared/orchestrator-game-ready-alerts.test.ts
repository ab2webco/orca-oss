import { describe, expect, it } from 'vitest'
import { DEFAULT_GAME_LEAD } from './orchestrator-game-lead'
import {
  emptyGameLeadAlertMemory,
  gameLeadAlertsOf,
  newGameLeadAlertsOf,
  type GameLeadAlertMemory
} from './orchestrator-game-lead-alerts'
import type { GameAgent, GameReview, OrchestratorGameState } from './orchestrator-game-state'

const URL = 'https://github.com/o/r/pull/1744'
const HEAD = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678'
const PUSHED = 'ffffffffe5f60718293a4b5c6d7e8f9012345678'
const NOW = Date.parse('2026-12-07T12:00:00Z')

const review = (headSha: string): GameReview =>
  ({
    provider: 'github',
    number: 1744,
    title: 'ORCA-1615 second review',
    url: URL,
    state: 'open',
    ci: 'success',
    mergeState: 'clean',
    headSha,
    ready: { verdict: 'ready', why: 'PR #1744 ready to merge: CI green, no review required' }
  }) as GameReview

const member = (headSha: string): GameAgent => ({
  paneKey: 'p-1615',
  displayName: 'ORCA-1615 work',
  agentType: 'claude',
  state: 'idle',
  toolName: null,
  isLeader: false,
  isMember: true,
  terminalHandle: 'term_1615',
  review: review(headSha)
})

/** The queue as one read saw it: listing the PR, empty, or not read at all. */
type Queue = 'queued' | 'empty' | 'unread'

const ENTRY = { id: '#1744', title: '', url: URL, position: 1, state: 'checks', since: null }

const stateOf = (headSha: string, queue: Queue) =>
  ({
    role: 'lead',
    review: null,
    agents: [member(headSha)],
    lead: { ...DEFAULT_GAME_LEAD, cap: 6 },
    project: {
      reviews: null,
      todo: null,
      ...(queue === 'unread'
        ? {}
        : { queue: { provider: 'github', entries: queue === 'queued' ? [ENTRY] : [] } })
    }
  }) as unknown as OrchestratorGameState

/** One watch tick, as `leadTick` runs it: the alerts that hold, then the ones not printed yet. */
const tick =
  (memory: GameLeadAlertMemory, printed: Set<string>) =>
  (headSha: string, queue: Queue): string[] =>
    newGameLeadAlertsOf(gameLeadAlertsOf(stateOf(headSha, queue), memory, NOW), printed)
      .map((one) => one.line)
      .filter((line) => line.includes('ready to merge'))

const READY = 'ORCA-1615 PR #1744 ready to merge: CI green, no review required: queue it.'

describe('a queued PR is not ready-to-merge news again at the head it was queued at (ORCA-1616)', () => {
  it('stays quiet when a later read misses the queue, and alerts again after a push', () => {
    const watch = tick(emptyGameLeadAlertMemory(), new Set())
    expect(watch(HEAD, 'empty')).toEqual([READY])
    expect(watch(HEAD, 'queued')).toEqual([])
    // Why: the read that missed the queue is what re-alerted #1744 and #1721 after the lead queued them.
    expect(watch(HEAD, 'unread')).toEqual([])
    expect(watch(HEAD, 'empty')).toEqual([])
    expect(watch(PUSHED, 'empty')).toEqual([READY])
  })

  it('stays quiet for a PR queued before the watch ever saw it ready', () => {
    const watch = tick(emptyGameLeadAlertMemory(), new Set())
    expect(watch(HEAD, 'queued')).toEqual([])
    expect(watch(HEAD, 'unread')).toEqual([])
  })

  it('stays quiet after a restart, from the keys the cursor kept', () => {
    const printed = new Set<string>()
    tick(emptyGameLeadAlertMemory(), printed)(HEAD, 'empty')
    tick(emptyGameLeadAlertMemory(), printed)(HEAD, 'queued')
    expect(tick(emptyGameLeadAlertMemory(), printed)(HEAD, 'unread')).toEqual([])
  })
})

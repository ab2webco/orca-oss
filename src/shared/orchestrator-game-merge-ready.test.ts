import { describe, expect, it } from 'vitest'
import { DEFAULT_GAME_LEAD } from './orchestrator-game-lead'
import { emptyGameLeadAlertMemory, gameLeadAlertsOf } from './orchestrator-game-lead-alerts'
import { idleNextOf } from './orchestrator-game-member-next'
import type { GameMergePolicy } from './orchestrator-game-merge-policy'
import { gameMergeReadyOf } from './orchestrator-game-merge-ready'
import { withGameReviewGates } from './orchestrator-game-review-gate'
import type { GameAgent, GameReview, OrchestratorGameState } from './orchestrator-game-state'
import { gameSweepReadyOf } from './orchestrator-game-sweep'

const HEAD = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678'
const LEAD: GameMergePolicy = { approver: 'lead', ownerWaits: 'none' }

const pr = (patch: Partial<GameReview> = {}): GameReview => ({
  provider: 'github',
  number: 41,
  title: 'PR',
  url: 'https://github.com/o/r/pull/41',
  state: 'open',
  ci: 'success',
  mergeState: 'clean',
  headSha: HEAD,
  gate: 'clean',
  ...patch
})

const verdictOf = (review: GameReview, ...policy: [GameMergePolicy?]) => {
  const ready = gameMergeReadyOf(review, policy.length > 0 ? policy[0] : LEAD)
  return ready && `${ready.verdict}${ready.blockedBy ? `:${ready.blockedBy}` : ''}`
}

describe('gameMergeReadyOf (ORCA-1517)', () => {
  it('calls a PR ready only with CI green, a clean merge state and a clean review at its head', () => {
    expect(verdictOf(pr())).toBe('ready')
    expect(verdictOf(pr({ ci: 'pending' }))).toBe('blocked:ci')
    expect(verdictOf(pr({ mergeState: 'blocked' }))).toBe('blocked:merge-state')
    expect(verdictOf(pr({ gate: 'none' }))).toBe('blocked:unreviewed')
    expect(verdictOf(pr({ gate: 'running' }))).toBe('blocked:running')
  })

  it('refuses ready while findings are open, whatever CI or the policy says', () => {
    expect(verdictOf(pr({ gate: 'findings' }))).toBe('blocked:findings')
    expect(verdictOf(pr({ gate: 'findings', ci: 'failure' }))).toBe('blocked:findings')
    expect(verdictOf(pr({ gate: 'findings' }), undefined)).toBe('blocked:findings')
    expect(gameMergeReadyOf(pr({ gate: 'findings' }), LEAD)?.why).toBe(
      'findings open on PR #41: its author fixes them, then game review again'
    )
  })

  it('needs no review when the project set no policy, and passes a GitLab MR with no merge state', () => {
    expect(verdictOf(pr({ gate: 'none' }), undefined)).toBe('ready')
    expect(gameMergeReadyOf(pr({ gate: 'none' }), undefined)?.why).toContain('no review required')
    expect(verdictOf(pr({ provider: 'gitlab', mergeState: undefined }))).toBe('ready')
  })

  it('waits for the person when they approve, and over-lines waits while the size is unread', () => {
    expect(verdictOf(pr(), { approver: 'owner', ownerWaits: 'none' })).toBe('owner')
    const overLines: GameMergePolicy = {
      approver: 'lead',
      ownerWaits: 'over-lines',
      overLines: 400
    }
    expect(gameMergeReadyOf(pr(), overLines)).toEqual({
      verdict: 'owner',
      why: 'PR #41 waits for the person (size unread; over 400 lines waits): game ask-owner'
    })
    const userVisible = gameMergeReadyOf(pr(), { approver: 'lead', ownerWaits: 'user-visible' })
    expect(userVisible?.verdict).toBe('ready')
    expect(userVisible?.why).toContain('if users see the change, game ask-owner first')
  })

  it('has nothing to say about a PR that is not open', () => {
    expect(gameMergeReadyOf(pr({ state: 'merged' }), LEAD)).toBeNull()
    expect(gameMergeReadyOf(pr({ state: 'draft' }), LEAD)).toBeNull()
  })
})

const member = (ticket: string, review: GameReview, more: Partial<GameAgent> = {}): GameAgent => ({
  paneKey: `p-${ticket}`,
  displayName: `${ticket} work`,
  agentType: 'claude',
  state: 'idle',
  toolName: null,
  isLeader: false,
  isMember: true,
  terminalHandle: `term_${ticket}`,
  review,
  ...more
})

const leadState = (agents: GameAgent[], policy: GameMergePolicy | undefined = LEAD) =>
  ({
    role: 'lead',
    review: null,
    agents,
    lead: { ...DEFAULT_GAME_LEAD, cap: 6, ...(policy ? { mergePolicy: policy } : {}) },
    project: { reviews: null, todo: null }
  }) as unknown as OrchestratorGameState

const at = (number: number) => `https://github.com/o/r/pull/${number}`
const clean = { url: at(1), headSha: HEAD, dispatchId: 'ctx_r', startedAt: '', verdict: 'clean' }
const findings = { ...clean, url: at(2), verdict: 'findings' }

describe("the lead's readiness consumers (ORCA-1517)", () => {
  const gated = () =>
    withGameReviewGates(
      leadState([
        member('ORCA-1', pr({ number: 1, url: at(1), gate: undefined })),
        member('ORCA-2', pr({ number: 2, url: at(2), gate: undefined })),
        member('ORCA-3', pr({ number: 3, url: at(3), gate: undefined, ci: 'pending' })),
        member('ORCA-4', pr({ number: 4, url: at(4), gate: undefined }), { found: true })
      ]),
      [clean, findings] as never
    )

  it("puts each PR's verdict on the lead's state under the project's policy", () => {
    const ready = gated().agents.map((agent) => agent.review?.ready?.verdict)
    expect(ready).toEqual(['ready', 'blocked', 'blocked', 'blocked'])
    const owner = withGameReviewGates(
      leadState([member('ORCA-1', pr({ number: 1, url: at(1) }))], {
        approver: 'owner',
        ownerWaits: 'none'
      }),
      [clean] as never
    )
    expect(owner.agents[0]?.review?.ready?.verdict).toBe('owner')
  })

  it('sweeps the ready PR and the one with findings, never a CI wait or a found session', () => {
    const lines = gameSweepReadyOf(gated()).map(
      ({ row, ready }) => `${row.ticket} ${ready.verdict}`
    )
    expect(lines).toEqual(['ORCA-1 ready', 'ORCA-2 blocked'])
    const queue = { provider: 'github', entries: [{ url: at(1) }] }
    const queued = { ...gated(), project: { reviews: null, todo: null, queue } }
    expect(gameSweepReadyOf(queued as never).map(({ row }) => row.ticket)).toEqual(['ORCA-2'])
  })

  it('alerts the lead once a PR is ready to merge, and not while it is in the queue', () => {
    const lines = (state: OrchestratorGameState) =>
      gameLeadAlertsOf(state, emptyGameLeadAlertMemory(), Date.now())
        .filter((one) => !one.quiet)
        .map((one) => one.line)
        .filter((line) => line.includes('ready to merge'))
    expect(lines(gated())).toEqual([
      'ORCA-1 PR #1 ready to merge: CI green, review clean: queue it.'
    ])
    const queued = {
      ...gated(),
      project: {
        reviews: null,
        todo: null,
        queue: { provider: 'github', entries: [{ url: at(1) }] }
      }
    } as unknown as OrchestratorGameState
    expect(lines(queued)).toEqual([])
  })

  it('gives the idle member the same next step the rule gives', () => {
    const [ready, open] = gated().agents
    expect(idleNextOf(ready?.review)).toBe('queue PR #1: ready to merge')
    expect(idleNextOf(open?.review)).toBe('send it the findings on PR #2, then game review again')
  })
})

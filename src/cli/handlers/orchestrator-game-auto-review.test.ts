import { describe, expect, it } from 'vitest'
import { RuntimeClientError, type RuntimeClient } from '../runtime-client'
import { withGameReviewGates } from '../../shared/orchestrator-game-review-gate'
import type { GameAgent, OrchestratorGameState } from '../../shared/orchestrator-game-state'
import { gameAutoReviewTargetsOf, gameAutoReviewTick } from './orchestrator-game-auto-review'

const URL = 'https://github.com/o/r/pull/12'
const HEAD = 'a1b2c3d4e5f6'
const UNREVIEWED = {
  verdict: 'blocked',
  blockedBy: 'unreviewed',
  why: 'no clean review at its head: game review 12'
} as const

const author = (review: Partial<NonNullable<GameAgent['review']>> = {}): GameAgent =>
  ({
    paneKey: 'p1',
    displayName: 'CIN-1 Cartelera',
    agentType: 'claude',
    state: 'idle',
    toolName: null,
    isLeader: false,
    isMember: true,
    review: {
      provider: 'github',
      number: 12,
      title: 'CIN-1 work',
      url: URL,
      state: 'open',
      ci: 'success',
      mergeState: 'clean',
      headSha: HEAD,
      gate: 'none',
      ready: UNREVIEWED,
      ...review
    }
  }) as GameAgent

const leadState = (
  agents: GameAgent[],
  autoReview = true,
  extra: Partial<OrchestratorGameState> = {}
): OrchestratorGameState =>
  ({
    role: 'lead',
    agents,
    lead: {
      cap: 4,
      mergePolicy: { approver: 'lead', ownerWaits: 'none', ...(autoReview && { autoReview }) }
    },
    ...extra
  }) as unknown as OrchestratorGameState

const RETRY_MS = 15 * 60_000

/**
 * The lead's Orca as a watch sees it: the claim answers after a delay, as the disk write does, and
 * one at a time, as the runtime's queue does. The store itself is tested in main's claim tests.
 */
function leadOrca(clock: { now: number }) {
  const claimedAt = new Map<string, number>()
  let queue = Promise.resolve()
  return {
    call: async (method: string, params: { url: string; headSha: string }) => {
      if (method !== 'game.autoReviewClaim') {
        throw new Error(`unexpected ${method}`)
      }
      const key = `${params.url}@${params.headSha}`
      const turn = queue.then(async () => {
        await new Promise((resolve) => setTimeout(resolve, 5))
        const at = claimedAt.get(key)
        const claimed = at === undefined || clock.now - at >= RETRY_MS
        if (claimed) {
          claimedAt.set(key, clock.now)
        }
        return claimed
      })
      queue = turn.then(() => undefined)
      return { ok: true, result: { claimed: await turn } }
    }
  } as unknown as RuntimeClient
}

describe('mergePolicy.autoReview targets (ORCA-1520)', () => {
  it("takes a launched member's open PR that is green with no review at its head", () => {
    expect(gameAutoReviewTargetsOf(leadState([author()]))).toEqual([
      { ticket: 'CIN-1', url: URL, number: 12, headSha: HEAD }
    ])
  })

  it("reads the lead state's own gate and readiness: green with no review, and nothing once reviewing", () => {
    const bare = author({ gate: undefined, ready: undefined })
    const gated = withGameReviewGates(leadState([bare]), [])
    expect(gameAutoReviewTargetsOf(gated).map((one) => one.ticket)).toEqual(['CIN-1'])
    const running = [{ url: URL, headSha: HEAD, dispatchId: 'ctx_r', startedAt: '2026-12-01' }]
    expect(gameAutoReviewTargetsOf(withGameReviewGates(leadState([bare]), running))).toEqual([])
    const dirty = author({ gate: undefined, ready: undefined, mergeState: 'dirty' })
    expect(gameAutoReviewTargetsOf(withGameReviewGates(leadState([dirty]), []))).toEqual([])
  })

  it('takes nothing with autoReview off, or on a member state', () => {
    expect(gameAutoReviewTargetsOf(leadState([author()], false))).toEqual([])
    expect(gameAutoReviewTargetsOf({ ...leadState([author()]), role: 'member' })).toEqual([])
  })

  it('skips a PR the readiness rule holds for anything but its review, a queued one, or one with no head read', () => {
    for (const review of [
      { ready: { verdict: 'blocked' as const, blockedBy: 'ci' as const, why: 'CI pending' } },
      { ready: { verdict: 'blocked' as const, blockedBy: 'merge-state' as const, why: 'dirty' } },
      { ready: { verdict: 'blocked' as const, blockedBy: 'running' as const, why: 'reading' } },
      { ready: { verdict: 'blocked' as const, blockedBy: 'findings' as const, why: 'open' } },
      { ready: { verdict: 'ready' as const, why: 'review clean' } },
      { ready: undefined },
      { headSha: undefined }
    ]) {
      expect(gameAutoReviewTargetsOf(leadState([author(review)])), JSON.stringify(review)).toEqual(
        []
      )
    }
    const queue = { provider: 'github', entries: [{ id: '#12', url: URL }] }
    expect(
      gameAutoReviewTargetsOf(leadState([author()], true, { project: { queue } as never }))
    ).toEqual([])
  })

  it("skips a ticket whose reviewer is live, paused or waiting on setup, and a reviewer's own PR", () => {
    const reviewer = {
      ...author(),
      paneKey: 'p2',
      worktree: { id: 'w2', displayName: 'cin-1-review', branch: 'refs/heads/bo/cin-1-review' }
    } as GameAgent
    expect(gameAutoReviewTargetsOf(leadState([reviewer]))).toEqual([])
    expect(
      gameAutoReviewTargetsOf(leadState([author(), { ...reviewer, review: undefined }]))
    ).toEqual([])
    const paused = { pausedMembers: [{ ticket: 'CIN-1-REVIEW' }] } as never
    expect(gameAutoReviewTargetsOf(leadState([author()], true, paused))).toEqual([])
    const queued = { queuedMembers: [{ ticket: 'CIN-1-REVIEW' }] } as never
    expect(gameAutoReviewTargetsOf(leadState([author()], true, queued))).toEqual([])
    expect(gameAutoReviewTargetsOf(leadState([{ ...author(), found: true } as GameAgent]))).toEqual(
      []
    )
  })
})

describe('mergePolicy.autoReview in game watch --lead (ORCA-1520)', () => {
  it('starts exactly one reviewer when two watches read the same green head at once', async () => {
    const orca = leadOrca({ now: Date.now() })
    const started: string[] = []
    const start = async ({ ticket }: { ticket: string }) => {
      started.push(ticket)
      return { where: 'on m2' }
    }
    const state = leadState([author()])

    const lines = await Promise.all([
      gameAutoReviewTick(orca, start)(state),
      gameAutoReviewTick(orca, start)(state)
    ])

    expect(started).toEqual(['CIN-1'])
    expect(lines.flat()).toEqual([
      'CIN-1 PR #12 is green with no review: autoReview started its reviewer on m2.'
    ])
  })

  it('does not start again from a restarted watch, and retries a refused head after 15 min', async () => {
    const clock = { now: Date.parse('2026-12-01T10:00:00Z') }
    const orca = leadOrca(clock)
    const refusal = new RuntimeClientError('cap_reached', 'm1 is at its cap of 4.\nFree one first.')
    const tries: string[] = []
    const refused = async ({ ticket }: { ticket: string }): Promise<{ where: string }> => {
      tries.push(ticket)
      throw refusal
    }
    const state = leadState([author()])
    const first = gameAutoReviewTick(orca, refused)

    expect(await first(state)).toEqual([
      'CIN-1 PR #12 autoReview could not start its reviewer: m1 is at its cap of 4. Free one first. It tries again in 15 min; game review 12 starts it now.'
    ])
    clock.now += RETRY_MS - 1
    expect(await gameAutoReviewTick(orca, refused)(state)).toEqual([])
    clock.now += 1
    expect(await first(state)).toEqual([])
    expect(tries).toEqual(['CIN-1', 'CIN-1'])
  })

  it('starts nothing on an Orca that cannot claim the head, and names it once', async () => {
    const old = {
      call: async () => {
        throw new RuntimeClientError('method_not_found', 'Unknown method game.autoReviewClaim')
      }
    } as unknown as RuntimeClient
    const started: string[] = []
    const tick = gameAutoReviewTick(old, async ({ ticket }) => {
      started.push(ticket)
      return { where: 'here' }
    })

    expect(await tick(leadState([author()]))).toEqual([
      'CIN-1 PR #12 autoReview could not claim its head on this Orca: Unknown method game.autoReviewClaim. game review 12 starts its reviewer by hand.'
    ])
    expect(await tick(leadState([author()]))).toEqual([])
    expect(started).toEqual([])
  })
})

describe('orchestratorGame.secondReview in game watch --lead (ORCA-1615)', () => {
  const withSecond = (secondReview: boolean): OrchestratorGameState => {
    const state = leadState([author()])
    const lead = { ...state.lead!, ...(secondReview && { secondReview: true as const }) }
    return { ...state, lead } as OrchestratorGameState
  }
  const recorder = (second: { where: string; single: string | null } | null | Error) => {
    const calls: string[] = []
    return {
      calls,
      start: async ({ ticket }: { ticket: string }) => {
        calls.push(`review ${ticket}`)
        return { where: 'on m2' }
      },
      startSecond: async ({ ticket }: { ticket: string }) => {
        calls.push(`second ${ticket}`)
        if (second instanceof Error) {
          throw second
        }
        return second
      }
    }
  }

  it('starts no second reviewer with the switch off', async () => {
    const run = recorder({ where: 'on m3', single: null })
    const tick = gameAutoReviewTick(leadOrca({ now: Date.now() }), run.start, run.startSecond)

    expect(await tick(withSecond(false))).toEqual([
      'CIN-1 PR #12 is green with no review: autoReview started its reviewer on m2.'
    ])
    expect(run.calls).toEqual(['review CIN-1'])
  })

  it('starts the Codex reviewer and then the plain one on a risky PR', async () => {
    const run = recorder({ where: 'on m3', single: null })
    const tick = gameAutoReviewTick(leadOrca({ now: Date.now() }), run.start, run.startSecond)

    expect(await tick(withSecond(true))).toEqual([
      'CIN-1 PR #12 touches a risky area: autoReview started its Codex reviewer on m3.',
      'CIN-1 PR #12 is green with no review: autoReview started its reviewer on m2.'
    ])
    expect(run.calls).toEqual(['second CIN-1', 'review CIN-1'])
  })

  it('lets the blind same-provider reviewer be the review when no host has Codex', async () => {
    const run = recorder({ where: 'here', single: 'no paired host with this project has room' })
    const tick = gameAutoReviewTick(leadOrca({ now: Date.now() }), run.start, run.startSecond)

    expect(await tick(withSecond(true))).toEqual([
      'CIN-1 PR #12 touches a risky area and no paired host can run Codex (no paired host with this project has room): autoReview started a blind same-provider reviewer here as its review.'
    ])
    expect(run.calls).toEqual(['second CIN-1'])
  })

  it('starts only the plain reviewer on a PR outside the risky areas, and still starts it when the second one fails', async () => {
    const unrisky = recorder(null)
    const tick = gameAutoReviewTick(
      leadOrca({ now: Date.now() }),
      unrisky.start,
      unrisky.startSecond
    )
    expect(await tick(withSecond(true))).toEqual([
      'CIN-1 PR #12 is green with no review: autoReview started its reviewer on m2.'
    ])

    const failing = recorder(new Error('Orca could not read the files of PR #12 here'))
    const again = gameAutoReviewTick(
      leadOrca({ now: Date.now() }),
      failing.start,
      failing.startSecond
    )
    expect(await again(withSecond(true))).toEqual([
      'CIN-1 PR #12 autoReview could not start its second reviewer: Orca could not read the files of PR #12 here. game review 12 --codex starts it.',
      'CIN-1 PR #12 is green with no review: autoReview started its reviewer on m2.'
    ])
  })
})

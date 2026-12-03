import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'
import { OrcaRuntimeService } from './orca-runtime'
import { GAME_SLOW_SOURCE_BUDGET_MS, GameSlowSources } from './orchestrator-game-slow-sources'

const dirs: string[] = []
afterAll(() => dirs.forEach((dir) => rmSync(dir, { recursive: true, force: true })))
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
})

const BRANCH = 'fabolivark/orca-708'
const OPEN_PR = {
  provider: 'github' as const,
  number: 1610,
  title: 'PR 1610',
  url: 'https://github.com/acme/app/pull/1610',
  state: 'open' as const,
  status: 'pending' as const,
  updatedAt: '2026-12-02T15:50:00Z'
}

function hostWithReview() {
  const runtime = new OrcaRuntimeService(null)
  const path = mkdtempSync(join(tmpdir(), 'orca-game-slow-'))
  dirs.push(path)
  const worktree = {
    id: `repo-a::${path}`,
    repoId: 'repo-a',
    path,
    branch: BRANCH
  }
  vi.spyOn(
    runtime as unknown as { getResolvedWorktreeMap: () => Promise<unknown> },
    'getResolvedWorktreeMap'
  ).mockResolvedValue(new Map([[worktree.id, worktree]]))
  vi.spyOn(runtime, 'getWorktreePs').mockResolvedValue({
    worktrees: [{ worktreeId: worktree.id, branch: BRANCH, agents: [] }]
  } as never)
  vi.spyOn(
    runtime as unknown as { resolveRepoSelector: () => Promise<unknown> },
    'resolveRepoSelector'
  ).mockResolvedValue({ id: 'repo-a', path } as never)
  const hosted = vi.spyOn(runtime, 'getHostedReviewForBranch')
  return { runtime, hosted, worktreeId: worktree.id }
}

/** The fake time the state read's budget started at, once it has. */
function watchBudgetStart(): () => number | undefined {
  let startedAt: number | undefined
  const begin = GameSlowSources.prototype.begin
  vi.spyOn(GameSlowSources.prototype, 'begin').mockImplementation(function (this: GameSlowSources) {
    startedAt = Date.now()
    return begin.call(this)
  })
  return () => startedAt
}

const REAL_IO_CAP_MS = 10_000

/**
 * Runs real I/O (the orca.yaml read) on real turns, and fake time only from the budget's start
 * until `ms` past it. Why: a loaded host needs any number of turns for that I/O (ORCA-708).
 */
async function settleWithin<T>(
  promise: Promise<T>,
  ms: number,
  budgetStartedAt: () => number | undefined
): Promise<T | 'still waiting'> {
  let settled: { value: T } | undefined
  void promise.then((value) => (settled = { value }))
  const realCap = performance.now() + REAL_IO_CAP_MS
  while (!settled && performance.now() < realCap) {
    await new Promise((resolve) => setImmediate(resolve))
    const startedAt = budgetStartedAt()
    if (startedAt !== undefined && Date.now() - startedAt < ms) {
      await vi.advanceTimersByTimeAsync(100)
    }
  }
  return settled ? settled.value : 'still waiting'
}

describe('game state with a hosted-review lookup that hangs (ORCA-708)', () => {
  it('answers within its budget, with the review marked stale', async () => {
    const { runtime, hosted, worktreeId } = hostWithReview()
    hosted.mockImplementation(() => new Promise(() => {}))
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    const budgetStartedAt = watchBudgetStart()

    const state = await settleWithin(
      runtime.getOrchestratorGameState({ worktreeId }),
      GAME_SLOW_SOURCE_BUDGET_MS + 1000,
      budgetStartedAt
    )

    expect(state).not.toBe('still waiting')
    expect(state).toMatchObject({ review: null, staleSources: ['review'] })
  })

  it('keeps the PR the last read found while the lookup hangs', async () => {
    const { runtime, hosted, worktreeId } = hostWithReview()
    hosted.mockResolvedValue(OPEN_PR as never)
    const fresh = await runtime.getOrchestratorGameState({ worktreeId })
    hosted.mockImplementation(() => new Promise(() => {}))
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    const budgetStartedAt = watchBudgetStart()

    const state = await settleWithin(
      runtime.getOrchestratorGameState({ worktreeId }),
      GAME_SLOW_SOURCE_BUDGET_MS + 1000,
      budgetStartedAt
    )

    expect(fresh).not.toHaveProperty('staleSources')
    expect(state).toMatchObject({
      review: { number: 1610, state: 'open' },
      staleSources: ['review']
    })
  })
})

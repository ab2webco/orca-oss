import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, afterEach, describe, expect, it, vi } from 'vitest'

import type * as ForgeProviderModule from '../source-control/forge-provider'

const forge = vi.hoisted(() => ({ getReviewForBranch: vi.fn() }))
vi.mock('../source-control/forge-provider', async (importOriginal) => ({
  ...(await importOriginal<typeof ForgeProviderModule>()),
  getForgeProviderForRepository: vi.fn(async () => ({
    id: 'github',
    getReviewForBranch: forge.getReviewForBranch
  }))
}))
// Why: the real gate spawns git in a dir that is no repo, and the fake clock spends the review budget meanwhile (ORCA-1801).
vi.mock('../git/repo-remote-presence', () => ({ repoHasRemote: vi.fn(async () => true) }))

import { OrcaRuntimeService } from './orca-runtime'
import type { GameProjectWorkCache } from './orchestrator-game-project-work'
import { GAME_SLOW_SOURCE_BUDGET_MS, GameSlowSources } from './orchestrator-game-slow-sources'
import { __resetHostedReviewBranchCacheForTests } from '../source-control/hosted-review-branch-cache'

const dirs: string[] = []
afterAll(() => dirs.forEach((dir) => rmSync(dir, { recursive: true, force: true })))
afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  forge.getReviewForBranch.mockReset()
  __resetHostedReviewBranchCacheForTests()
})

const BRANCH = 'fabolivark/orca-1552'
const GH_KILL_MS = 30_000
const OPEN_PR = {
  provider: 'github' as const,
  number: 1620,
  title: 'PR 1620',
  url: 'https://github.com/acme/app/pull/1620',
  state: 'open' as const,
  status: 'pending' as const,
  updatedAt: '2026-12-03T10:00:00Z'
}

/** The real hosted-review cache and backoff, under a forge provider the test drives. */
function hostWithForge() {
  const runtime = new OrcaRuntimeService(null)
  const path = mkdtempSync(join(tmpdir(), 'orca-game-backoff-'))
  dirs.push(path)
  const worktree = { id: `repo-a::${path}`, repoId: 'repo-a', path, branch: BRANCH }
  const internals = runtime as unknown as Record<string, unknown>
  vi.spyOn(
    internals as { getResolvedWorktreeMap: () => Promise<unknown> },
    'getResolvedWorktreeMap'
  ).mockResolvedValue(new Map([[worktree.id, worktree]]))
  vi.spyOn(runtime, 'getWorktreePs').mockResolvedValue({
    worktrees: [{ worktreeId: worktree.id, branch: BRANCH, agents: [] }]
  } as never)
  vi.spyOn(
    internals as { resolveRepoSelector: () => Promise<unknown> },
    'resolveRepoSelector'
  ).mockResolvedValue({ id: 'repo-a', path } as never)
  vi.spyOn(
    internals as { getHostedReviewExecutionOptions: () => unknown },
    'getHostedReviewExecutionOptions'
  ).mockReturnValue(undefined)
  // Why: its real read runs git in the dir and outlives the test, so Windows refuses afterAll's rm (ORCA-1555).
  vi.spyOn(internals.gameProjectWork as GameProjectWorkCache, 'read').mockResolvedValue({
    reviews: null,
    todo: null
  })
  return { runtime, worktreeId: worktree.id }
}

/** A gh call to a blackholed GitHub: it hangs until Orca kills it at 30 s. */
const hangsUntilKilled = () =>
  new Promise<never>((_, reject) => {
    setTimeout(() => reject(new Error('gh: killed after 30s')), GH_KILL_MS)
  })

const REAL_IO_CAP_MS = 10_000

/**
 * Runs real I/O (the orca.yaml read) on real turns, and fake time only from the read's budget
 * start until `ms` past it, so a loaded host cannot use up the window (ORCA-708).
 */
async function stateWithin(
  runtime: OrcaRuntimeService,
  worktreeId: string,
  ms: number
): Promise<Record<string, unknown> | 'still waiting'> {
  let startedAt: number | undefined
  const begin = GameSlowSources.prototype.begin
  const spy = vi
    .spyOn(GameSlowSources.prototype, 'begin')
    .mockImplementation(function (this: GameSlowSources) {
      startedAt = Date.now()
      return begin.call(this)
    })
  let settled: { value: unknown } | undefined
  void runtime.getOrchestratorGameState({ worktreeId }).then((value) => (settled = { value }))
  const realCap = performance.now() + REAL_IO_CAP_MS
  while (!settled && performance.now() < realCap) {
    await new Promise((resolve) => setImmediate(resolve))
    if (startedAt !== undefined && Date.now() - startedAt < ms) {
      await vi.advanceTimersByTimeAsync(100)
    }
  }
  spy.mockRestore()
  return settled ? (settled.value as Record<string, unknown>) : 'still waiting'
}

const BUDGET_AND_SOME = GAME_SLOW_SOURCE_BUDGET_MS + 1000

// Why only the review: this host's project-work read has no provider and is not under test.
const staleReview = (state: Record<string, unknown> | 'still waiting'): boolean | 'still waiting' =>
  state === 'still waiting'
    ? state
    : ((state.staleSources as string[] | undefined) ?? []).includes('review')

describe('game state while the hosted-review lookup backs off after a hang (ORCA-1552)', () => {
  it('keeps the review stale while the lookup fails fast in backoff', async () => {
    const { runtime, worktreeId } = hostWithForge()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    forge.getReviewForBranch.mockImplementation(hangsUntilKilled)

    const hung = await stateWithin(runtime, worktreeId, BUDGET_AND_SOME)
    await vi.advanceTimersByTimeAsync(GH_KILL_MS)
    const backingOff = await stateWithin(runtime, worktreeId, BUDGET_AND_SOME)

    expect(hung).toMatchObject({ review: null })
    expect(staleReview(hung)).toBe(true)
    expect(forge.getReviewForBranch).toHaveBeenCalledTimes(1)
    expect(backingOff).toMatchObject({ review: null })
    expect(staleReview(backingOff)).toBe(true)
  })

  it('keeps the PR the last read found, marked stale, while the cache serves it in backoff', async () => {
    const { runtime, worktreeId } = hostWithForge()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    forge.getReviewForBranch.mockResolvedValue(OPEN_PR)
    const fresh = await stateWithin(runtime, worktreeId, BUDGET_AND_SOME)
    // Why past the found-review TTL: a fresh cached answer never asks GitHub.
    await vi.advanceTimersByTimeAsync(61_000)
    forge.getReviewForBranch.mockImplementation(hangsUntilKilled)

    await stateWithin(runtime, worktreeId, BUDGET_AND_SOME)
    await vi.advanceTimersByTimeAsync(GH_KILL_MS)
    const backingOff = await stateWithin(runtime, worktreeId, BUDGET_AND_SOME)

    expect(staleReview(fresh)).toBe(false)
    expect(forge.getReviewForBranch).toHaveBeenCalledTimes(2)
    expect(backingOff).toMatchObject({ review: { number: 1620, state: 'open' } })
    expect(staleReview(backingOff)).toBe(true)
  })

  it('clears the mark once a lookup answers after the backoff', async () => {
    const { runtime, worktreeId } = hostWithForge()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    forge.getReviewForBranch.mockImplementation(hangsUntilKilled)
    await stateWithin(runtime, worktreeId, BUDGET_AND_SOME)
    await vi.advanceTimersByTimeAsync(GH_KILL_MS)
    // Why 61 s: the first backoff window is 60 s.
    await vi.advanceTimersByTimeAsync(61_000)
    forge.getReviewForBranch.mockResolvedValue(OPEN_PR)

    const answered = await stateWithin(runtime, worktreeId, BUDGET_AND_SOME)

    expect(answered).toMatchObject({ review: { number: 1620 } })
    expect(staleReview(answered)).toBe(false)
  })

  it('never marks a lookup that fails fast with nothing known, like an unconfigured tracker', async () => {
    const { runtime, worktreeId } = hostWithForge()
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'Date'] })
    forge.getReviewForBranch.mockRejectedValue(new Error('gh: not logged in'))

    const first = await stateWithin(runtime, worktreeId, BUDGET_AND_SOME)
    const backingOff = await stateWithin(runtime, worktreeId, BUDGET_AND_SOME)

    expect(first).toMatchObject({ review: null })
    expect(staleReview(first)).toBe(false)
    expect(staleReview(backingOff)).toBe(false)
  })
})

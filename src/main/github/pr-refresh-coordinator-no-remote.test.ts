import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { coordinatorMocks, moduleMocks } = await vi.hoisted(async () => {
  const moduleMocks = await import('./pr-refresh-coordinator-test-mocks')
  return { coordinatorMocks: moduleMocks.createPRRefreshCoordinatorMocks(), moduleMocks }
})

vi.mock('electron', () => moduleMocks.electronModuleMock(coordinatorMocks))
vi.mock('./client', () => moduleMocks.clientModuleMock(coordinatorMocks))
vi.mock('./github-api-repository', () =>
  moduleMocks.githubApiRepositoryModuleMock(coordinatorMocks)
)
vi.mock('./rate-limit', () => moduleMocks.rateLimitModuleMock(coordinatorMocks))
vi.mock('../git/repo-remote-presence', () =>
  moduleMocks.repoRemotePresenceModuleMock(coordinatorMocks)
)
vi.mock('../ipc/ui', () => moduleMocks.ipcUiModuleMock(coordinatorMocks))

import { makeCandidate } from './pr-refresh-coordinator-test-harness'

const {
  sendMock,
  getPRForBranchOutcomeMock,
  getOriginGitHubApiRepositoryMock,
  getRateLimitMock,
  repoHasRemoteMock
} = coordinatorMocks

const HOUR_MS = 60 * 60_000

// The wt10 profile from ORCA-1690: one repo and ten worktrees, all visible.
const worktreeCandidates = Array.from({ length: 11 }, (_, index) =>
  makeCandidate({
    cacheKey: `/repo::branch-${index}`,
    branch: `branch-${index}`,
    worktreeId: `wt-${index}`
  })
)

function authFailure(): unknown {
  return {
    kind: 'upstream-error',
    errorType: 'auth',
    message: 'GitHub authentication is unavailable. Check your gh login.',
    fetchedAt: Date.now()
  }
}

describe('pr-refresh-coordinator for repos that cannot have a PR', () => {
  beforeEach(() => {
    moduleMocks.resetPRRefreshCoordinatorMocks(coordinatorMocks)
  })

  afterEach(() => {
    vi.useRealTimers()
  })

  it('spends no gh call in an hour on a repo with no remote', async () => {
    const { reportVisiblePRRefreshCandidates } = await import('./pr-refresh-coordinator')
    repoHasRemoteMock.mockResolvedValue(false)
    getPRForBranchOutcomeMock.mockImplementation(async () => authFailure())

    reportVisiblePRRefreshCandidates(worktreeCandidates, 1, 1)
    await vi.advanceTimersByTimeAsync(HOUR_MS - 1)

    expect(getPRForBranchOutcomeMock).not.toHaveBeenCalled()
    expect(getRateLimitMock).not.toHaveBeenCalled()
    expect(getOriginGitHubApiRepositoryMock).not.toHaveBeenCalled()
    const events = sendMock.mock.calls.map(([, event]) => event)
    expect(events.filter((event) => event.status === 'in-flight')).toHaveLength(0)
    const outcomes = events.filter((event) => event.outcome)
    expect(outcomes.every((event) => event.outcome.kind === 'no-pr')).toBe(true)
    // Each worktree is answered at 0, 15, 30 and 45 minutes: the no-review interval.
    expect(outcomes).toHaveLength(44)
  })

  it('looks the PR up again once the repo has a remote', async () => {
    const { reportVisiblePRRefreshCandidates } = await import('./pr-refresh-coordinator')
    repoHasRemoteMock.mockResolvedValue(false)
    getPRForBranchOutcomeMock.mockResolvedValue({ kind: 'no-pr', fetchedAt: Date.now() })

    reportVisiblePRRefreshCandidates([worktreeCandidates[0]], 1, 1)
    await vi.advanceTimersByTimeAsync(0)
    expect(getPRForBranchOutcomeMock).not.toHaveBeenCalled()

    repoHasRemoteMock.mockResolvedValue(true)
    await vi.advanceTimersByTimeAsync(15 * 60_000)

    expect(getPRForBranchOutcomeMock).toHaveBeenCalledTimes(1)
  })

  it('keeps the normal lookup when git cannot say whether there is a remote', async () => {
    const { enqueuePRRefresh } = await import('./pr-refresh-coordinator')
    repoHasRemoteMock.mockResolvedValue(null)
    getPRForBranchOutcomeMock.mockResolvedValue({ kind: 'no-pr', fetchedAt: Date.now() })

    enqueuePRRefresh(makeCandidate(), 'active', 80, 1)
    await vi.advanceTimersByTimeAsync(0)

    expect(getPRForBranchOutcomeMock).toHaveBeenCalledTimes(1)
  })

  it('does not gate a manual refresh', async () => {
    const { refreshPRNow } = await import('./pr-refresh-coordinator')
    repoHasRemoteMock.mockResolvedValue(false)
    getPRForBranchOutcomeMock.mockResolvedValue({ kind: 'no-pr', fetchedAt: Date.now() })

    await refreshPRNow(makeCandidate())

    expect(getPRForBranchOutcomeMock).toHaveBeenCalledTimes(1)
  })

  it('waits the no-review interval after gh reports no session', async () => {
    const { reportVisiblePRRefreshCandidates } = await import('./pr-refresh-coordinator')
    getPRForBranchOutcomeMock.mockImplementation(async () => authFailure())

    reportVisiblePRRefreshCandidates([worktreeCandidates[0]], 1, 1)
    await vi.advanceTimersByTimeAsync(0)
    expect(getPRForBranchOutcomeMock).toHaveBeenCalledTimes(1)
    const firstOutcome = sendMock.mock.calls
      .map(([, event]) => event)
      .find((event) => event.outcome)
    expect(firstOutcome.outcome.nextAutoRetryAt).toBe(Date.now() + 15 * 60_000)

    await vi.advanceTimersByTimeAsync(15 * 60_000 - 1)
    expect(getPRForBranchOutcomeMock).toHaveBeenCalledTimes(1)
    await vi.advanceTimersByTimeAsync(1)
    expect(getPRForBranchOutcomeMock).toHaveBeenCalledTimes(2)
  })
})

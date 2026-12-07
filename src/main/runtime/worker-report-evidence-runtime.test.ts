import { afterEach, describe, expect, it, vi } from 'vitest'
import { OrcaRuntimeService } from './orca-runtime'

const HEAD = 'abcdef1234567890abcdef1234567890abcdef12'

function report(artifacts: { kind: string; ref: string }[]) {
  return JSON.stringify({
    outcome: 'succeeded',
    messageId: 'msg_done',
    envelope: { artifacts }
  })
}

function harness(options: { federated: boolean }) {
  const recorded = vi.fn((_task: string, _message: string, _evidence: string) => true)
  const runtime = new OrcaRuntimeService()
  runtime.setOrchestrationDb({
    getDispatchContextById: () => ({ task_id: 'task_1', assignee_handle: 'term_member' }),
    getTask: () => ({
      result: report([
        { kind: 'pr', ref: '#42' },
        { kind: 'file', ref: '/host/wt/docs/report.md' }
      ])
    }),
    getFederatedDispatch: () =>
      options.federated
        ? { environment_id: 'env_linux', remote_worktree_id: 'remote-wt-7' }
        : undefined,
    getWorkerDispatch: () => ({
      worktree_id: options.federated ? null : 'local-wt-3',
      start_options: JSON.stringify({ leadWorktreeId: 'lead-wt' })
    }),
    recordWorkerReportEvidence: recorded
  } as never)
  const internals = runtime as unknown as Record<string, unknown>
  internals.getResolvedWorktreeMap = async () =>
    new Map([
      ['lead-wt', { id: 'lead-wt', repoId: 'repo-lead' }],
      ['local-wt-3', { id: 'local-wt-3', repoId: 'repo-member' }]
    ])
  const review = vi.fn(async () => ({ number: 42, headSha: HEAD }))
  internals.getGameReviewForBranch = review
  const hostReads = (method: string) =>
    method === 'worktree.show'
      ? { worktree: { path: '/host/wt' } }
      : method === 'git.history'
        ? {
            items: [{ id: HEAD }],
            currentRef: { name: 'orca-1601', revision: HEAD, category: 'branches' }
          }
        : { content: '# done', isBinary: false }
  const remote = vi
    .spyOn(runtime, 'callOrchestrationWorkerServer')
    .mockImplementation(async (_env, method) => hostReads(method))
  const local = {
    show: vi
      .spyOn(runtime, 'showManagedWorktree')
      .mockImplementation(async () => hostReads('worktree.show').worktree as never),
    history: vi
      .spyOn(runtime, 'getRuntimeGitHistory')
      .mockImplementation(async () => hostReads('git.history') as never),
    preview: vi
      .spyOn(runtime, 'readFileExplorerPreview')
      .mockImplementation(async () => hostReads('files.readPreview') as never)
  }
  vi.spyOn(runtime, 'noteGameFleetChanged').mockImplementation(() => {})
  return { runtime, recorded, review, remote, local }
}

const evidenceOf = (recorded: ReturnType<typeof harness>['recorded']) =>
  JSON.parse(recorded.mock.calls[0]![2]) as { verified: number; artifacts: { detail: string }[] }

describe('checkWorkerReportEvidence in the runtime', () => {
  afterEach(() => vi.restoreAllMocks())

  it("reads a paired host's member through the host and its remote worktree, never the home checkout", async () => {
    const { runtime, recorded, review, remote, local } = harness({ federated: true })

    runtime.checkWorkerReportEvidence('dispatch_remote', 'msg_done')
    await vi.waitFor(() => expect(recorded).toHaveBeenCalled())

    expect(evidenceOf(recorded)).toMatchObject({ verified: 2 })
    expect(
      remote.mock.calls
        .map(([env, method, params]) => [env, method, (params as { worktree: string }).worktree])
        .sort()
    ).toEqual([
      ['env_linux', 'files.readPreview', 'id:remote-wt-7'],
      ['env_linux', 'git.history', 'id:remote-wt-7'],
      ['env_linux', 'worktree.show', 'id:remote-wt-7']
    ])
    expect(local.show).not.toHaveBeenCalled()
    expect(local.history).not.toHaveBeenCalled()
    expect(local.preview).not.toHaveBeenCalled()
    // Why the lead's repo: the home reads the PR there, as the remote member's review does.
    expect(review).toHaveBeenCalledWith({
      repoSelector: 'id:repo-lead',
      branch: 'orca-1601',
      currentHeadOid: HEAD
    })
  })

  it("reads a local member's own worktree and its repo's PR", async () => {
    const { runtime, recorded, review, remote, local } = harness({ federated: false })

    runtime.checkWorkerReportEvidence('dispatch_local', 'msg_done')
    await vi.waitFor(() => expect(recorded).toHaveBeenCalled())

    expect(evidenceOf(recorded)).toMatchObject({ verified: 2 })
    expect(remote).not.toHaveBeenCalled()
    expect(local.show).toHaveBeenCalledWith('id:local-wt-3')
    expect(local.preview).toHaveBeenCalledWith('id:local-wt-3', 'docs/report.md')
    expect(review).toHaveBeenCalledWith({
      repoSelector: 'id:repo-member',
      branch: 'orca-1601',
      currentHeadOid: HEAD
    })
  })

  it('checks an unverified PR once more a minute later, then stops', async () => {
    vi.useFakeTimers()
    try {
      const { runtime, recorded, review } = harness({ federated: false })
      review.mockResolvedValueOnce({ number: 42, headSha: 'f'.repeat(40) })

      runtime.checkWorkerReportEvidence('dispatch_local', 'msg_done')
      await vi.waitFor(() => expect(recorded).toHaveBeenCalledTimes(1))
      expect(evidenceOf(recorded).verified).toBe(1)

      await vi.advanceTimersByTimeAsync(60_000)
      await vi.waitFor(() => expect(recorded).toHaveBeenCalledTimes(2))
      expect(JSON.parse(recorded.mock.calls[1]![2])).toMatchObject({ verified: 2 })

      await vi.advanceTimersByTimeAsync(120_000)
      expect(recorded).toHaveBeenCalledTimes(2)
    } finally {
      vi.useRealTimers()
    }
  })
})

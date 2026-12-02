import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { OrcaRuntimeService } from './orca-runtime'

const dirs: string[] = []
afterAll(() => dirs.forEach((dir) => rmSync(dir, { recursive: true, force: true })))

const PR_HEAD = 'df8377d793f56fec6a89ca8b298791d67cdbe926'
// Why: the repo's main checkout on the member's host sits behind, on an older main commit.
const MAIN_CHECKOUT_HEAD = 'ca20b282bec746fa5113236cb97736c7282e2f3c'

const merged = {
  provider: 'github' as const,
  number: 1557,
  title: 'fix(ci): a fix PR must show its new tests fail on the base',
  url: 'https://github.com/acme/app/pull/1557',
  state: 'merged' as const,
  status: 'success' as const,
  updatedAt: '2026-12-01T06:59:42Z',
  headSha: PR_HEAD
}

const tempDir = () => {
  const path = mkdtempSync(join(tmpdir(), 'orca-game-merged-'))
  dirs.push(path)
  return path
}

// Why the stub: the GitHub lookup hides a merged branch PR unless it was merged at the HEAD it is
// given, and without one it reads the main checkout's HEAD (client-merged-pr-visibility.test.ts).
function hostWith(worktrees: { id: string; path: string; branch: string; head: string }[]) {
  const runtime = new OrcaRuntimeService(null)
  vi.spyOn(
    runtime as unknown as { getResolvedWorktreeMap: () => Promise<unknown> },
    'getResolvedWorktreeMap'
  ).mockResolvedValue(
    new Map(worktrees.map((one) => [one.id, { ...one, repoId: 'repo-orca' }] as const))
  )
  vi.spyOn(
    runtime as unknown as { resolveRepoSelector: () => Promise<unknown> },
    'resolveRepoSelector'
  ).mockResolvedValue({ id: 'repo-orca', path: worktrees[0].path } as never)
  const hosted = vi
    .spyOn(runtime, 'getHostedReviewForBranch')
    .mockImplementation(async (args) =>
      args.branch === 'fabolivark/orca-1511' &&
      (args.currentHeadOid ?? MAIN_CHECKOUT_HEAD) === PR_HEAD
        ? (merged as never)
        : null
    )
  return { runtime, hosted }
}

describe('game state reads a merged PR as merged (ORCA-1545)', () => {
  it("a member on a paired host whose main checkout is behind reads its own PR's merge", async () => {
    const path = tempDir()
    const member = {
      id: `repo-orca::${path}`,
      path,
      branch: 'refs/heads/fabolivark/orca-1511',
      head: PR_HEAD
    }
    const { runtime, hosted } = hostWith([member])
    vi.spyOn(runtime, 'getWorktreePs').mockResolvedValue({
      worktrees: [{ worktreeId: member.id, branch: 'fabolivark/orca-1511', agents: [] }]
    } as never)

    const state = await runtime.getOrchestratorGameState({ worktreeId: member.id })

    expect(state.review).toMatchObject({ number: 1557, state: 'merged' })
    expect(hosted).toHaveBeenCalledWith(expect.objectContaining({ currentHeadOid: PR_HEAD }))
  })

  it("the lead's row for a member reads the member's merged PR", async () => {
    const leadPath = tempDir()
    const memberPath = tempDir()
    const lead = {
      id: `repo-orca::${leadPath}`,
      path: leadPath,
      branch: 'refs/heads/main',
      head: MAIN_CHECKOUT_HEAD
    }
    const member = {
      id: `repo-orca::${memberPath}`,
      path: memberPath,
      branch: 'refs/heads/fabolivark/orca-1511',
      head: PR_HEAD
    }
    const { runtime } = hostWith([lead, member])
    vi.spyOn(runtime, 'getWorktreePs').mockResolvedValue({
      worktrees: [
        {
          worktreeId: lead.id,
          branch: 'main',
          agents: [{ paneKey: 'tab:lead', agentType: 'claude', state: 'working' }]
        },
        {
          worktreeId: member.id,
          branch: 'fabolivark/orca-1511',
          agents: [
            {
              paneKey: 'tab:1511',
              parentPaneKey: 'tab:lead',
              agentType: 'claude',
              state: 'idle'
            }
          ]
        }
      ]
    } as never)

    const state = await runtime.getOrchestratorGameState({
      worktreeId: lead.id,
      paneKey: 'tab:lead'
    })

    const row = state.agents.find((one) => one.paneKey === 'tab:1511')
    expect(row?.review).toMatchObject({ number: 1557, state: 'merged' })
  })
})

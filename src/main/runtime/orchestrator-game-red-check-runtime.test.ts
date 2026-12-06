import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterAll, describe, expect, it, vi } from 'vitest'
import { OrcaRuntimeService } from './orca-runtime'
import { GameRedCheckRecords } from './orchestrator-game-red-check-records'
import { GameReviewRecords } from './orchestrator-game-review-records'

const dirs: string[] = []
afterAll(() => dirs.forEach((dir) => rmSync(dir, { recursive: true, force: true })))
const tempDir = () => {
  const dir = mkdtempSync(join(tmpdir(), 'orca-game-red-check-'))
  dirs.push(dir)
  return dir
}

const BRANCH = 'fabolivark/orca-1596'
const URL = 'https://github.com/acme/app/pull/1718'
const HEAD = 'b48b6474ae1d5d6435ed147b92b50578e35f19aa'

async function leadStateAt(headSha: string, redCheck: { flagged: boolean }) {
  const runtime = new OrcaRuntimeService(null)
  const path = tempDir()
  const worktree = { id: `repo-app::${path}`, repoId: 'repo-app', path, branch: BRANCH }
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
  ).mockResolvedValue({ id: 'repo-app', path } as never)
  vi.spyOn(runtime, 'getHostedReviewForBranch').mockResolvedValue({
    provider: 'github',
    number: 1718,
    title: 'feat(ci): per-test proof',
    url: URL,
    state: 'open',
    status: 'success',
    updatedAt: '2026-12-06T10:00:00Z',
    mergeable: 'MERGEABLE',
    headSha
  } as never)
  const redChecks = new GameRedCheckRecords(tempDir)
  await redChecks.save({
    url: URL,
    headSha: HEAD,
    runId: 47676636509,
    checkedAt: '2026-12-06T17:00:00.000Z',
    summary: { redOnBase: redCheck.flagged ? 0 : 17, tests: 51, enforced: false, ...redCheck }
  })
  const reviewRecords = new GameReviewRecords(tempDir)
  Object.assign(runtime, { gameReviewRecords: reviewRecords, gameRedCheckRecords: redChecks })
  return runtime.getOrchestratorGameState({ worktreeId: worktree.id })
}

describe("a lead's game state shows the red check of its PR at the head CI ran on (ORCA-1596)", () => {
  it('shows the check at that head, and nothing once a new head lands', async () => {
    const checked = await leadStateAt(HEAD, { flagged: false })
    expect(checked.review?.redCheck).toEqual({
      redOnBase: 17,
      tests: 51,
      flagged: false,
      enforced: false
    })
    const pushed = await leadStateAt('ffffeeee5f60718293a4b5c6d7e8f9012345678', { flagged: false })
    expect(pushed.review).toMatchObject({ number: 1718 })
    expect(pushed.review?.redCheck).toBeUndefined()
  })

  it('flags a PR whose new tests all pass on the base on its ready line', async () => {
    const state = await leadStateAt(HEAD, { flagged: true })
    expect(state.review?.redCheck?.flagged).toBe(true)
    expect(state.review?.ready?.why).toMatch(/; red check: no new test fails on the base$/)
  })
})

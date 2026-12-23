import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TODO_ITEM, fakeClient, stateWith } from './orchestrator-game-launch-test-fixtures'
import { gameReviewHandlers } from './orchestrator-game-review'
import { findGameReviewAuthor, gameReviewBranchReadsOf } from './orchestrator-game-review-author'
import { RuntimeClientError, type RuntimeClient } from '../runtime-client'
import type { GameAgent } from '../../shared/orchestrator-game-state'

const PR_41 = 'https://github.com/koombea/cineco/pull/41'
const PR_42 = 'https://github.com/koombea/cineco/pull/42'
const HEAD_41 = 'a1b2c3d4e5f6a7b8'
const HEAD_42 = 'f0e1d2c3b4a59687'

const hosted = (number: number, url: string, headSha: string, state = 'open') => ({
  provider: 'github',
  number,
  title: `fix: part ${number} (CIN-12)`,
  url,
  state,
  status: 'success',
  updatedAt: '2026-12-16T12:00:00Z',
  mergeable: 'MERGEABLE',
  headSha
})

// The member left ana/cin-12-old (merged) and ana/cin-12-two (open #42) for its current branch.
const PRS: Record<string, unknown> = {
  'ana/cin-12-two': hosted(42, PR_42, HEAD_42),
  'ana/cin-12-old': hosted(40, 'https://github.com/koombea/cineco/pull/40', 'c0ffee00', 'merged')
}
const LEFT = ['ana/cin-12-two', 'ana/cin-12', 'ana/cin-12-old', 'main']

const author = (overrides: Partial<GameAgent> = {}): GameAgent => ({
  paneKey: 'tab:author',
  displayName: 'Pip · CIN-12 Cartelera page',
  agentType: 'claude',
  state: 'working',
  toolName: null,
  isLeader: false,
  isMember: true,
  terminalHandle: 'term_author',
  worktree: { id: 'repo1::/wt/cin-12', branch: 'refs/heads/ana/cin-12', displayName: 'CIN-12' },
  account: { provider: 'claude', id: 'acct_ana', email: 'ana@example.com' },
  review: {
    provider: 'github',
    number: 41,
    title: 'feat: cartelera (CIN-12)',
    url: PR_41,
    state: 'open',
    ci: 'success',
    headSha: HEAD_41,
    gate: 'none'
  },
  ...overrides
})

const leadState = (agents: GameAgent[]) =>
  stateWith({
    role: 'lead',
    agents,
    worktree: { id: 'repo1::/repo', path: '/repo', branch: 'main', displayName: 'cineco' },
    lead: { autostart: false, cap: 3, agent: 'claude', openPrCap: 9 },
    project: {
      reviews: { provider: 'github', total: 2, url: null, items: [] },
      todo: { provider: 'jira', total: 1, url: null, items: [TODO_ITEM] }
    }
  })

const reading = {
  provider: 'claude',
  status: 'ok',
  session: { usedPercent: 10, windowMinutes: 300, resetsAt: null, resetDescription: null },
  weekly: { usedPercent: 10, windowMinutes: 10080, resetsAt: null, resetDescription: null },
  updatedAt: Date.now(),
  error: null
}

// Why a second account: a reviewer never runs on its author's.
const TWO_ACCOUNTS = {
  claude: {
    accounts: [
      { id: 'acct_ana', email: 'ana@example.com' },
      { id: 'acct_cy', email: 'cy@example.com' }
    ],
    activeAccountId: null
  },
  codex: { accounts: [], activeAccountId: null },
  rateLimits: {
    claude: null,
    codex: null,
    inactiveClaudeAccounts: ['acct_ana', 'acct_cy'].map((accountId) => ({
      accountId,
      rateLimits: reading,
      updatedAt: Date.now(),
      isFetching: false
    })),
    inactiveCodexAccounts: []
  }
}

/** A lead's Orca whose member worktree left LEFT's branches, and whose PR reads go by branch. */
function leadOrca(state: unknown, branches: (() => unknown) | null = () => ({ branches: LEFT })) {
  const fake = fakeClient(
    state,
    { id: 'run_1' },
    {
      'game.reviewStarted': { records: 1 },
      'accounts.snapshot': TWO_ACCOUNTS
    }
  )
  const call = fake.client.call.bind(fake.client)
  const client = {
    call: async (method: string, params: Record<string, unknown>) => {
      if (method === 'game.memberBranches') {
        fake.calls.push([method, params])
        if (!branches) {
          throw new RuntimeClientError('method_not_found', 'Unknown method game.memberBranches')
        }
        return { ok: true, result: branches() }
      }
      if (method === 'hostedReview.forBranch') {
        fake.calls.push([method, params])
        return { ok: true, result: PRS[params.branch as string] ?? null }
      }
      return call(method, params)
    }
  } as unknown as RuntimeClient
  return { client, calls: fake.calls }
}

const review = (client: RuntimeClient, target: string) =>
  gameReviewHandlers()['game review']({
    flags: new Map([['target', target]]),
    client,
    cwd: '/repo',
    json: true
  })

const paramsOf = (calls: [string, unknown][], method: string) =>
  calls.find(([name]) => name === method)?.[1] as Record<string, unknown> | undefined

const methodsOf = (calls: [string, unknown][]) => calls.map(([method]) => method)

describe("game review of a member's PR from a branch it left (ORCA-1774)", () => {
  const saved = { ...process.env }

  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    process.env.ORCA_WORKTREE_ID = 'repo1::/repo'
    process.env.ORCA_TERMINAL_HANDLE = 'h1'
    process.env.ORCA_PANE_KEY = 'tab:leaf'
  })

  afterEach(() => {
    vi.restoreAllMocks()
    process.env = { ...saved }
  })

  it('reviews PR #42 by its number from its own branch, past the PR on the current branch', async () => {
    const { client, calls } = leadOrca(leadState([author()]))

    await review(client, '42')

    expect(paramsOf(calls, 'game.memberBranches')).toEqual({ worktree: 'id:repo1::/wt/cin-12' })
    const read = calls.filter(([method]) => method === 'hostedReview.forBranch')
    expect(read.map(([, params]) => params)).toEqual(
      ['ana/cin-12-two', 'ana/cin-12-old', 'main'].map((branch) => ({ repo: 'id:repo1', branch }))
    )
    expect(paramsOf(calls, 'orchestration.workerStart')).toMatchObject({
      name: 'cin-12-review',
      baseBranch: 'origin/ana/cin-12-two'
    })
    expect(paramsOf(calls, 'orchestration.taskCreate')?.spec).toContain(
      `PR: ${PR_42} (#42) at head ${HEAD_42}.`
    )
    expect(paramsOf(calls, 'game.reviewStarted')).toEqual({
      url: PR_42,
      headSha: HEAD_42,
      dispatchId: 'dispatch_1'
    })
  })

  it('reviews the PR on the current branch by its number without reading other branches', async () => {
    const { client, calls } = leadOrca(leadState([author()]))

    await review(client, '41')

    expect(methodsOf(calls)).not.toContain('game.memberBranches')
    expect(paramsOf(calls, 'game.reviewStarted')).toMatchObject({ url: PR_41, headSha: HEAD_41 })
  })

  it('lists every open PR of a ticket that has several, and starts nothing', async () => {
    const { client, calls } = leadOrca(leadState([author()]))

    await expect(review(client, 'CIN-12')).rejects.toThrow(
      `CIN-12 has 2 open PRs (#41 ${PR_41}, #42 ${PR_42}); name one, like game review 41.`
    )
    expect(methodsOf(calls)).not.toContain('orchestration.taskCreate')
  })

  it("reviews a ticket's one open PR when the current branch has none", async () => {
    const { client, calls } = leadOrca(leadState([author({ review: undefined })]))

    await review(client, 'cin-12')

    expect(paramsOf(calls, 'game.reviewStarted')).toMatchObject({ url: PR_42, headSha: HEAD_42 })
  })

  it('refuses as before when the host is too old to name the branches', async () => {
    const { client, calls } = leadOrca(leadState([author()]), null)

    await expect(review(client, '42')).rejects.toThrow(
      'No member of this lead has an open PR for PR #42'
    )
    expect(methodsOf(calls)).not.toContain('hostedReview.forBranch')
  })
})

describe('gameReviewBranchReadsOf', () => {
  it("asks a paired host's member for its branches there, and reads its PR in the lead's repo", async () => {
    const remote = author({
      paneKey: 'remote:ctx_1',
      worktree: { id: 'repoR::/m2/wt/cin-12', branch: 'ana/cin-12', displayName: 'CIN-12' },
      remote: { host: 'm2', environmentId: 'env_m2', stateKnown: true }
    })
    const lead = leadOrca(leadState([remote]))
    const there = leadOrca(null)
    const opened: string[] = []
    const reads = gameReviewBranchReadsOf(lead.client, async (host) => {
      opened.push(host)
      return there.client
    })

    const found = await findGameReviewAuthor(
      { agents: [remote], worktree: leadState([]).worktree },
      { url: `${PR_42}/` },
      reads
    )

    expect(opened).toEqual(['env_m2'])
    expect(paramsOf(there.calls, 'game.memberBranches')).toEqual({
      worktree: 'id:repoR::/m2/wt/cin-12'
    })
    expect(methodsOf(lead.calls)).not.toContain('game.memberBranches')
    expect(paramsOf(lead.calls, 'hostedReview.forBranch')).toEqual({
      repo: 'id:repo1',
      branch: 'ana/cin-12-two'
    })
    expect(found.review.number).toBe(42)
    expect(found.worktree?.branch).toBe('ana/cin-12-two')
  })
})

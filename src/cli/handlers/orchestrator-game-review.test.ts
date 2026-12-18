import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TODO_ITEM, fakeClient, stateWith } from './orchestrator-game-launch-test-fixtures'
import {
  gameReviewHandlers,
  gameReviewAuthorOf,
  gameReviewTargetOf
} from './orchestrator-game-review'
import type { RuntimeClient } from '../runtime-client'
import type { GameAgent } from '../../shared/orchestrator-game-state'

const PR_URL = 'https://github.com/koombea/cineco/pull/41'
const HEAD = 'a1b2c3d4e5f6a7b8'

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
    url: PR_URL,
    state: 'open',
    ci: 'success',
    headSha: HEAD,
    gate: 'none'
  },
  ...overrides
})

// Why two open PRs at a cap of two: a reviewer adds no PR, so the open-PR cap must not stop it.
const leadState = (agents: GameAgent[] = [author()]) =>
  stateWith({
    role: 'lead',
    agents,
    worktree: { id: 'repo1::/repo', path: '/repo', branch: 'main', displayName: 'cineco' },
    lead: { autostart: false, cap: 3, agent: 'claude', openPrCap: 1 },
    project: {
      reviews: {
        provider: 'github',
        total: 2,
        url: null,
        items: [{ id: '41', title: 'feat: other (CIN-99)', url: PR_URL }]
      },
      todo: { provider: 'jira', total: 1, url: null, items: [TODO_ITEM] }
    }
  })

const reading = (used: number) => ({
  provider: 'claude',
  status: 'ok',
  session: { usedPercent: used, windowMinutes: 300, resetsAt: null, resetDescription: null },
  weekly: { usedPercent: used, windowMinutes: 10080, resetsAt: null, resetDescription: null },
  updatedAt: Date.now(),
  error: null
})

// Why the author's account freest: auto must still pass it over for the other one.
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
    inactiveClaudeAccounts: [
      { accountId: 'acct_ana', rateLimits: reading(5), updatedAt: Date.now(), isFetching: false },
      { accountId: 'acct_cy', rateLimits: reading(40), updatedAt: Date.now(), isFetching: false }
    ],
    inactiveCodexAccounts: []
  }
}

const review = (client: RuntimeClient, target = 'cin-12', extra: [string, string][] = []) =>
  gameReviewHandlers()['game review']({
    flags: new Map([['target', target], ...extra]),
    client,
    cwd: '/repo',
    json: true
  })

const paramsOf = (calls: [string, unknown][], method: string) =>
  calls.find(([name]) => name === method)?.[1] as Record<string, unknown> | undefined

describe('orca game review', () => {
  const saved = { ...process.env }
  let output: string[] = []

  beforeEach(() => {
    output = []
    vi.spyOn(console, 'log').mockImplementation((line: string) => {
      output.push(line)
    })
    process.env.ORCA_WORKTREE_ID = 'repo1::/repo'
    process.env.ORCA_TERMINAL_HANDLE = 'h1'
    process.env.ORCA_PANE_KEY = 'tab:leaf'
    delete process.env.ORCA_GAME_LOCALE
  })

  afterEach(() => {
    vi.restoreAllMocks()
    process.env = { ...saved }
  })

  it('starts its own member beside the live author, from its pushed branch, past the open-PR cap', async () => {
    const { client, calls } = fakeClient(
      leadState(),
      { id: 'run_1' },
      {
        'accounts.snapshot': TWO_ACCOUNTS,
        'game.reviewStarted': { records: 1 }
      }
    )

    await review(client)

    const worker = paramsOf(calls, 'orchestration.workerStart')
    expect(worker).toMatchObject({
      worktree: 'new-child',
      name: 'cin-12-review',
      baseBranch: 'origin/ana/cin-12',
      claudeAccountId: 'acct_cy',
      // ORCA-1670: Claude denies the reviewer push and merge, as its brief asks.
      memberPermission: 'no-push'
    })
    expect(paramsOf(calls, 'game.memberRecord')).toMatchObject({
      member: { ticket: 'CIN-12-REVIEW', permission: 'no-push' }
    })
    expect(paramsOf(calls, 'game.reviewStarted')).toEqual({
      url: PR_URL,
      headSha: HEAD,
      dispatchId: 'dispatch_1'
    })
    expect(JSON.parse(output.join('\n')).result.review).toEqual({
      url: PR_URL,
      number: 41,
      headSha: HEAD,
      gate: 'running',
      where: 'on this Orca: no other paired host has room for it'
    })
  })

  it("briefs the PR at its head and the ticket, never the lead's prompt", async () => {
    const { client, calls } = fakeClient(
      leadState(),
      { id: 'run_1' },
      {
        'accounts.snapshot': TWO_ACCOUNTS
      }
    )

    await review(client, '41')

    const spec = paramsOf(calls, 'orchestration.taskCreate')?.spec as string
    expect(spec).toContain(`PR: ${PR_URL} (#41) at head ${HEAD}.`)
    expect(spec).toContain(`git fetch origin pull/41/head && git checkout --detach ${HEAD}`)
    expect(spec).toContain('Ticket: CIN-12 https://jira.example/browse/CIN-12.')
    expect(spec).not.toContain('Implement CIN-12')
    expect(paramsOf(calls, 'orchestration.taskCreate')?.taskTitle).toMatch(/· CIN-12 review$/)
  })

  it("never picks the author's account, and refuses it named", async () => {
    const named = fakeClient(leadState(), { id: 'run_1' }, { 'accounts.snapshot': TWO_ACCOUNTS })
    await expect(review(named.client, 'CIN-12', [['account', 'ana@example.com']])).rejects.toThrow(
      "ana@example.com runs CIN-12's author; a reviewer needs another account."
    )
    expect(named.calls.map(([method]) => method)).not.toContain('orchestration.workerStart')
  })

  it('refuses a second reviewer while the first runs', async () => {
    const reviewer = author({
      paneKey: 'tab:reviewer',
      displayName: 'Bo · CIN-12 review',
      worktree: {
        id: 'repo1::/wt/cin-12-review',
        branch: 'refs/heads/bo/cin-12-review',
        displayName: 'Bo · CIN-12 review'
      },
      review: undefined
    })
    const { client, calls } = fakeClient(leadState([author(), reviewer]))

    await expect(review(client)).rejects.toThrow(
      'CIN-12-REVIEW is already running (Bo · CIN-12 review)'
    )
    expect(calls.map(([method]) => method)).not.toContain('orchestration.taskCreate')
  })

  it('refuses before anything starts when the head is not read yet', async () => {
    const unread = author({ review: { ...author().review!, headSha: undefined } })
    const { client, calls } = fakeClient(leadState([unread]))

    await expect(review(client)).rejects.toThrow('Orca has not read the head of PR #41 yet')
    expect(calls.map(([method]) => method)).not.toContain('orchestration.taskCreate')
  })
})

describe('gameReviewTargetOf', () => {
  it('reads a ticket, a PR number or a PR URL', () => {
    expect(gameReviewTargetOf('cin-12')).toEqual({ ticket: 'CIN-12' })
    expect(gameReviewTargetOf('#41')).toEqual({ number: 41 })
    expect(gameReviewTargetOf(PR_URL)).toEqual({ url: PR_URL })
    expect(() => gameReviewTargetOf('')).toThrow('Name the PR to review')
  })
})

describe('gameReviewAuthorOf', () => {
  it('finds the member by its PR URL, ignoring a slash or fragment', () => {
    expect(gameReviewAuthorOf({ agents: [author()] }, { url: `${PR_URL}/#top` }).paneKey).toBe(
      'tab:author'
    )
  })

  it('refuses a ticket whose member has no open PR', () => {
    const merged = author({ review: { ...author().review!, state: 'merged' } })
    expect(() => gameReviewAuthorOf({ agents: [merged] }, { ticket: 'CIN-12' })).toThrow(
      'No member of this lead has an open PR for CIN-12'
    )
  })
})

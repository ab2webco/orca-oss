import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TODO_ITEM, fakeClient, stateWith } from './orchestrator-game-launch-test-fixtures'
import { gameReviewHandlers } from './orchestrator-game-review'
import {
  GAME_MEMBER_BRANCHES_TIMEOUT_MS,
  findGameReviewAuthor,
  gameReviewBranchReadsOf
} from './orchestrator-game-review-author'
import { RuntimeClientError, type RuntimeClient } from '../runtime-client'
import type { GameAgent } from '../../shared/orchestrator-game-state'

const PR_41 = 'https://github.com/koombea/cineco/pull/41'
const PR_42 = 'https://github.com/koombea/cineco/pull/42'
const PR_43 = 'https://github.com/koombea/cineco/pull/43'
const PR_48 = 'https://github.com/koombea/cineco/pull/48'
const HEAD_41 = 'a1b2c3d4e5f6a7b8'
const HEAD_42 = 'f0e1d2c3b4a59687'

const hosted = (
  number: number,
  url: string,
  headSha: string,
  state = 'open',
  title = `fix: part ${number} (CIN-12)`
) => ({
  provider: 'github',
  number,
  title,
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
  'ana/cin-12-old': hosted(40, 'https://github.com/koombea/cineco/pull/40', 'c0ffee00', 'merged'),
  // Another member's PR (CIN-13), whose branch a CIN-12 member may have checked out.
  'bo/cin-13': hosted(43, PR_43, 'beef0043', 'open', 'feat: horarios (CIN-13)')
}
// Why no main: the member's host drops the default branch before it answers.
const LEFT = ['ana/cin-12-two', 'ana/cin-12', 'ana/cin-12-old']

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

// CIN-13's member, now on a later branch with no PR; its first PR #43 is on bo/cin-13.
const other = (overrides: Partial<GameAgent> = {}): GameAgent =>
  author({
    paneKey: 'tab:other',
    displayName: 'Bo · CIN-13 Horarios',
    terminalHandle: 'term_other',
    worktree: { id: 'repo1::/wt/cin-13', branch: 'bo/cin-13-next', displayName: 'CIN-13' },
    account: { provider: 'claude', id: 'acct_bo', email: 'bo@example.com' },
    review: undefined,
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

// Why a third account: a reviewer never runs on its author's.
const ACCOUNTS = [
  { id: 'acct_ana', email: 'ana@example.com' },
  { id: 'acct_bo', email: 'bo@example.com' },
  { id: 'acct_cy', email: 'cy@example.com' }
]
const THREE_ACCOUNTS = {
  claude: { accounts: ACCOUNTS, activeAccountId: null },
  codex: { accounts: [], activeAccountId: null },
  rateLimits: {
    claude: null,
    codex: null,
    inactiveClaudeAccounts: ACCOUNTS.map(({ id: accountId }) => ({
      accountId,
      rateLimits: reading,
      updatedAt: Date.now(),
      isFetching: false
    })),
    inactiveCodexAccounts: []
  }
}

type Branches = Record<string, string[]>

/** A lead's Orca whose members' worktrees left these branches, and whose PR reads go by branch. */
function leadOrca(
  state: unknown,
  branches: Branches | null = { 'id:repo1::/wt/cin-12': LEFT },
  prs: Record<string, unknown> = PRS
) {
  const fake = fakeClient(
    state,
    { id: 'run_1' },
    {
      'game.reviewStarted': { records: 1 },
      'accounts.snapshot': THREE_ACCOUNTS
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
        return { ok: true, result: { branches: branches[params.worktree as string] ?? [] } }
      }
      if (method === 'hostedReview.forBranch') {
        fake.calls.push([method, params])
        return { ok: true, result: prs[params.branch as string] ?? null }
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
      ['ana/cin-12-two', 'ana/cin-12-old'].map((branch) => ({ repo: 'id:repo1', branch }))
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

  it("reviews an open PR on the member's current branch that the state could not read (F6)", async () => {
    const prs = { ...PRS, 'ana/cin-12': hosted(41, PR_41, HEAD_41) }
    const { client, calls } = leadOrca(
      leadState([author({ review: undefined })]),
      { 'id:repo1::/wt/cin-12': [] },
      prs
    )

    await review(client, 'CIN-12')

    expect(paramsOf(calls, 'game.reviewStarted')).toMatchObject({ url: PR_41, headSha: HEAD_41 })
  })
})

describe("game review counts a left branch's PR only for the member its ticket names (ORCA-1774 F1)", () => {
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

  // CIN-12's member once checked out CIN-13's PR branch, so it sits in CIN-12's reflog too.
  const CHECKED_OUT = ['bo/cin-13', 'ana/cin-12-two', 'ana/cin-12']

  it('names the member whose ticket the PR names, not one that checked its branch out', async () => {
    const { client, calls } = leadOrca(leadState([author(), other()]), {
      'id:repo1::/wt/cin-12': CHECKED_OUT,
      'id:repo1::/wt/cin-13': ['bo/cin-13']
    })

    await review(client, '43')

    expect(paramsOf(calls, 'orchestration.workerStart')).toMatchObject({ name: 'cin-13-review' })
    expect(paramsOf(calls, 'game.reviewStarted')).toMatchObject({ url: PR_43 })
  })

  it('refuses a PR whose own member is gone, though another member checked its branch out', async () => {
    const { client, calls } = leadOrca(leadState([author()]), {
      'id:repo1::/wt/cin-12': CHECKED_OUT
    })

    await expect(review(client, '43')).rejects.toThrow(
      'No member of this lead has an open PR for PR #43'
    )
    expect(methodsOf(calls)).not.toContain('orchestration.taskCreate')
  })

  it("never lists another ticket's PR under a ticket, nor reads its branch", async () => {
    const { client, calls } = leadOrca(leadState([author({ review: undefined })]), {
      'id:repo1::/wt/cin-12': ['bo/cin-13', 'ana/cin-12']
    })

    await expect(review(client, 'CIN-12')).rejects.toThrow(
      'No member of this lead has an open PR for CIN-12'
    )
    const read = calls.filter(([method]) => method === 'hostedReview.forBranch')
    expect(read.map(([, params]) => (params as { branch: string }).branch)).toEqual(['ana/cin-12'])
  })

  it("takes a left branch's PR whose title names the member's ticket, alone or with another, and no PR that names none", async () => {
    const prs = {
      'ana/spike': hosted(45, 'https://github.com/koombea/cineco/pull/45', 'f00d0045'),
      'ana/tidy': hosted(
        46,
        'https://github.com/koombea/cineco/pull/46',
        'f00d0046',
        'open',
        'chore: tidy'
      ),
      'ana/both': hosted(
        47,
        'https://github.com/koombea/cineco/pull/47',
        'f00d0047',
        'open',
        'fix (CIN-12, CIN-13)'
      )
    }
    const left = { 'id:repo1::/wt/cin-12': ['ana/spike', 'ana/tidy', 'ana/both'] }

    // Why #47 counts: a branch that names no ticket leaves the title to decide, and it names CIN-12.
    for (const [number, headSha] of [
      ['45', 'f00d0045'],
      ['47', 'f00d0047']
    ]) {
      const { client, calls } = leadOrca(leadState([author()]), left, prs)
      await review(client, number!)
      expect(paramsOf(calls, 'game.reviewStarted')).toMatchObject({ headSha })
    }

    const { client } = leadOrca(leadState([author()]), left, prs)
    await expect(review(client, '46')).rejects.toThrow(
      'No member of this lead has an open PR for PR #46'
    )
  })

  // #1768 and #1769's shape: both of one ticket's PRs cite in their title the older ticket they build on.
  const citing = (number: number, url: string, headSha: string) =>
    hosted(number, url, headSha, 'open', `docs: drop what CIN-3 removed (CIN-12)`)

  it("finds a member's own left-branch PR whose title also cites an older ticket, and lists both", async () => {
    const prs = { 'ana/cin-12-two': citing(42, PR_42, HEAD_42) }
    const state = leadState([
      author({ review: { ...author().review!, title: 'docs: drop what CIN-3 removed (CIN-12)' } })
    ])
    const left = { 'id:repo1::/wt/cin-12': ['ana/cin-12-two'] }

    const byNumber = leadOrca(state, left, prs)
    await review(byNumber.client, '42')
    expect(paramsOf(byNumber.calls, 'game.reviewStarted')).toMatchObject({
      url: PR_42,
      headSha: HEAD_42
    })

    const { client, calls } = leadOrca(state, left, prs)
    await expect(review(client, 'CIN-12')).rejects.toThrow(
      `CIN-12 has 2 open PRs (#41 ${PR_41}, #42 ${PR_42}); name one, like game review 41.`
    )
    expect(methodsOf(calls)).not.toContain('orchestration.taskCreate')
  })

  it("takes a PR from the member's own branch whose title names only another ticket", async () => {
    const prs = {
      'ana/cin-12-two': hosted(42, PR_42, HEAD_42, 'open', 'fix: the crash CIN-30 reported')
    }
    const current = { ...author().review!, title: 'fix: the parser CIN-30 needs' }

    const left = leadOrca(
      leadState([author()]),
      { 'id:repo1::/wt/cin-12': ['ana/cin-12-two'] },
      prs
    )
    await review(left.client, '42')
    expect(paramsOf(left.calls, 'game.reviewStarted')).toMatchObject({ url: PR_42 })

    const { client, calls } = leadOrca(leadState([author({ review: current })]), {
      'id:repo1::/wt/cin-12': []
    })
    await review(client, '41')
    expect(paramsOf(calls, 'game.reviewStarted')).toMatchObject({ url: PR_41 })
  })

  it("never counts another project's key like macos-26 as the ticket a branch names", async () => {
    const prs = {
      'ci/macos-26': hosted(48, PR_48, 'f00d0048', 'open', 'ci: run on macos-26 (CIN-12)')
    }
    const { client, calls } = leadOrca(
      leadState([author()]),
      { 'id:repo1::/wt/cin-12': ['ci/macos-26'] },
      prs
    )

    await review(client, '48')

    expect(paramsOf(calls, 'game.reviewStarted')).toMatchObject({ url: PR_48 })
  })

  it('refuses a PR two members of its ticket both left, and names them', async () => {
    const again = author({
      paneKey: 'tab:again',
      displayName: 'Cy · CIN-12 Cartelera again',
      terminalHandle: 'term_again',
      worktree: { id: 'repo1::/wt/cin-12-b', branch: 'cy/cin-12-b', displayName: 'CIN-12' },
      account: { provider: 'claude', id: 'acct_cy', email: 'cy@example.com' },
      review: undefined
    })
    const { client, calls } = leadOrca(leadState([author(), again]), {
      'id:repo1::/wt/cin-12': LEFT,
      'id:repo1::/wt/cin-12-b': ['ana/cin-12-two']
    })

    await expect(review(client, '42')).rejects.toThrow(
      `${PR_42} is on branches of 2 members (Pip · CIN-12 Cartelera page, Cy · CIN-12 Cartelera again)`
    )
    expect(methodsOf(calls)).not.toContain('orchestration.taskCreate')
  })

  // CIN-12's member now sits on bo/cin-13, the branch CIN-13's member left with its PR #43.
  const onCin13 = { id: 'repo1::/wt/cin-12', branch: 'bo/cin-13', displayName: 'CIN-12' }
  const PR_43_REVIEW = {
    provider: 'github' as const,
    number: 43,
    title: 'feat: horarios (CIN-13)',
    url: PR_43,
    state: 'open' as const,
    ci: 'success' as const,
    headSha: 'beef0043',
    gate: 'none' as const
  }

  it("never takes another ticket's PR on the current branch the state could not read (R1)", async () => {
    const sitting = author({ worktree: onCin13, review: undefined })
    const noLeft = { 'id:repo1::/wt/cin-12': [] }

    for (const target of ['CIN-12', '43']) {
      const { client, calls } = leadOrca(leadState([sitting]), noLeft)
      await expect(review(client, target)).rejects.toThrow(
        `No member of this lead has an open PR for ${target === '43' ? 'PR #43' : 'CIN-12'}`
      )
      expect(methodsOf(calls)).not.toContain('orchestration.taskCreate')
    }

    const { client, calls } = leadOrca(leadState([sitting, other()]), {
      ...noLeft,
      'id:repo1::/wt/cin-13': ['bo/cin-13']
    })
    await review(client, '43')
    expect(paramsOf(calls, 'orchestration.workerStart')).toMatchObject({ name: 'cin-13-review' })
  })

  it("names the real author of a PR another member's state shows on its current branch (R2)", async () => {
    const sitting = author({ worktree: onCin13, review: PR_43_REVIEW })
    const { client, calls } = leadOrca(leadState([sitting, other()]), {
      'id:repo1::/wt/cin-12': [],
      'id:repo1::/wt/cin-13': ['bo/cin-13']
    })

    await review(client, '43')

    expect(paramsOf(calls, 'orchestration.workerStart')).toMatchObject({ name: 'cin-13-review' })
    expect(paramsOf(calls, 'game.reviewStarted')).toMatchObject({ url: PR_43 })

    const byTicket = leadOrca(leadState([sitting]), { 'id:repo1::/wt/cin-12': [] })
    await expect(review(byTicket.client, 'CIN-12')).rejects.toThrow(
      'No member of this lead has an open PR for CIN-12'
    )
  })

  it("names the real author when the sitter's state PR title names both tickets (branch decides)", async () => {
    const both = { ...PR_43_REVIEW, title: 'feat: horarios on CIN-12 parser (CIN-13)' }
    const sitting = author({ worktree: onCin13, review: both })
    const left = { 'id:repo1::/wt/cin-12': [], 'id:repo1::/wt/cin-13': ['bo/cin-13'] }
    const prs = { ...PRS, 'bo/cin-13': hosted(43, PR_43, 'beef0043', 'open', both.title) }

    for (const target of ['43', PR_43, 'CIN-13']) {
      const { client, calls } = leadOrca(leadState([sitting, other()]), left, prs)
      await review(client, target)
      expect(paramsOf(calls, 'orchestration.workerStart')).toMatchObject({ name: 'cin-13-review' })
      expect(paramsOf(calls, 'game.reviewStarted')).toMatchObject({ url: PR_43 })
    }

    const { client } = leadOrca(leadState([sitting, other()]), left, prs)
    await expect(review(client, 'CIN-12')).rejects.toThrow(
      'No member of this lead has an open PR for CIN-12'
    )
  })

  it('still takes a current-branch PR whose title names its own ticket and another one', async () => {
    const both = {
      ...PR_43_REVIEW,
      number: 41,
      title: 'fix (CIN-12, CIN-13)',
      url: PR_41,
      headSha: HEAD_41
    }

    for (const target of ['41', 'CIN-12']) {
      const { client, calls } = leadOrca(leadState([author({ review: both })]), {
        'id:repo1::/wt/cin-12': []
      })
      await review(client, target)
      expect(paramsOf(calls, 'orchestration.workerStart')).toMatchObject({ name: 'cin-12-review' })
      expect(paramsOf(calls, 'game.reviewStarted')).toMatchObject({ url: PR_41, headSha: HEAD_41 })
    }
  })

  it('still takes a current-branch PR that names no ticket, from the state or read again', async () => {
    const tidy = { ...PR_43_REVIEW, number: 41, title: 'chore: tidy', url: PR_41, headSha: HEAD_41 }
    const onSpike = { id: 'repo1::/wt/cin-12', branch: 'ana/spike', displayName: 'CIN-12' }
    const noLeft = { 'id:repo1::/wt/cin-12': [] }

    for (const target of ['41', 'CIN-12']) {
      const { client, calls } = leadOrca(
        leadState([author({ worktree: onSpike, review: tidy })]),
        noLeft
      )
      await review(client, target)
      expect(paramsOf(calls, 'game.reviewStarted')).toMatchObject({ url: PR_41, headSha: HEAD_41 })
    }

    const prs = { 'ana/spike': hosted(41, PR_41, HEAD_41, 'open', 'chore: tidy') }
    const { client, calls } = leadOrca(
      leadState([author({ worktree: onSpike, review: undefined })]),
      noLeft,
      prs
    )
    await review(client, 'CIN-12')
    expect(paramsOf(calls, 'game.reviewStarted')).toMatchObject({ url: PR_41, headSha: HEAD_41 })
  })
})

const remoteMember = (host: string, repo?: string | null, overrides: Partial<GameAgent> = {}) =>
  author({
    paneKey: `remote:ctx_${host}`,
    worktree: { id: `repoR::/${host}/wt/cin-12`, branch: 'ana/cin-12', displayName: 'CIN-12' },
    remote: {
      host,
      environmentId: `env_${host}`,
      stateKnown: true,
      ...(repo === undefined ? {} : { repo })
    },
    ...overrides
  })

describe('gameReviewBranchReadsOf', () => {
  const remoteLeft = (host: string) => ({ [`id:repoR::/${host}/wt/cin-12`]: LEFT })

  it("asks a paired host's member for its branches there, and reads its PR in the lead's repo", async () => {
    const remote = remoteMember('m2', null)
    const lead = leadOrca(leadState([remote]))
    const there = leadOrca(null, remoteLeft('m2'))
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

  it("reads a --repo member's PRs in its own repo (F2)", async () => {
    const remote = remoteMember('m2', 'name:cineco-api')
    const lead = leadOrca(leadState([remote]))
    const there = leadOrca(null, remoteLeft('m2'))
    const reads = gameReviewBranchReadsOf(lead.client, async () => there.client)

    await findGameReviewAuthor(
      { agents: [remote], worktree: leadState([]).worktree },
      { number: 42 },
      reads
    )

    expect(paramsOf(lead.calls, 'hostedReview.forBranch')).toEqual({
      repo: 'name:cineco-api',
      branch: 'ana/cin-12-two'
    })
  })

  it("reads no left branch when the state does not say a paired member's repo (F2)", async () => {
    const remote = remoteMember('m2')
    const lead = leadOrca(leadState([remote]))
    const there = leadOrca(null, remoteLeft('m2'))
    const reads = gameReviewBranchReadsOf(lead.client, async () => there.client)

    await expect(
      findGameReviewAuthor(
        { agents: [remote], worktree: leadState([]).worktree },
        { number: 42 },
        reads
      )
    ).rejects.toThrow('No member of this lead has an open PR for PR #42')
    expect(methodsOf(lead.calls)).not.toContain('hostedReview.forBranch')
  })

  it('asks every paired host at once, each with a short bound (F4)', async () => {
    const members = [
      remoteMember('m2', null),
      remoteMember('m3', null, { paneKey: 'remote:ctx_m3b', displayName: 'Bo · CIN-13 Horarios' })
    ]
    const lead = leadOrca(leadState(members))
    const asked: { host: string; options: unknown }[] = []
    let answerM2: (value: unknown) => void = () => {}
    const reads = gameReviewBranchReadsOf(
      lead.client,
      async (host) =>
        ({
          call: (_method: string, _params: unknown, options: unknown) => {
            asked.push({ host, options })
            return host === 'env_m2'
              ? new Promise((resolve) => {
                  answerM2 = resolve
                })
              : Promise.resolve({ ok: true, result: { branches: [] } })
          }
        }) as unknown as RuntimeClient
    )

    const found = findGameReviewAuthor(
      { agents: members, worktree: leadState([]).worktree },
      { number: 99 },
      reads
    ).catch((error: unknown) => error)
    await vi.waitFor(() =>
      expect(asked.map(({ host }) => host).sort()).toEqual(['env_m2', 'env_m3'])
    )
    answerM2({ ok: true, result: { branches: [] } })
    await found

    expect(asked.map(({ options }) => options)).toEqual([
      { timeoutMs: GAME_MEMBER_BRANCHES_TIMEOUT_MS },
      { timeoutMs: GAME_MEMBER_BRANCHES_TIMEOUT_MS }
    ])
    expect(GAME_MEMBER_BRANCHES_TIMEOUT_MS).toBeLessThanOrEqual(15_000)
  })
})

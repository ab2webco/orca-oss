import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TODO_ITEM, fakeClient, stateWith } from './orchestrator-game-launch-test-fixtures'
import {
  gameCodexReviewDepsOf,
  gameReviewWithCodexHandlers,
  startGameCodexReview
} from './orchestrator-game-codex-review'
import type { HostCapabilitiesReader } from './orchestrator-game-review-host'
import type { HostAccountsReader } from './orchestrator-game-codex-review-host'
import type { GamePrFilesReader } from './orchestrator-game-pr-files'
import type { RuntimeClient } from '../runtime-client'
import type { GameAgent } from '../../shared/orchestrator-game-state'
import type { RuntimeAccountsSnapshot } from '../../shared/managed-account-list-entries'
import {
  ORCHESTRATION_FEDERATION_MEMBER_ACCOUNT_EXCLUDED_RUNTIME_CAPABILITY as EXCLUDES,
  ORCHESTRATION_WORKER_DONE_REVIEW_RUNTIME_CAPABILITY as TAKES_REVIEW,
  ORCHESTRATION_WORKER_LAUNCH_PREFERENCES_RUNTIME_CAPABILITY,
  ORCHESTRATION_WORKER_SETUP_QUEUE_RUNTIME_CAPABILITY,
  GAME_MEMBER_PERMISSION_RUNTIME_CAPABILITY
} from '../../shared/protocol-version'

const PR_URL = 'https://github.com/koombea/cineco/pull/41'
const HEAD = 'a1b2c3d4e5f6a7b8'
const RISKY_FILES = ['src/main/ssh/ssh-connection.ts', 'README.md']

const author = (overrides: Partial<GameAgent> = {}): GameAgent => ({
  paneKey: 'tab:author',
  displayName: 'Pip · CIN-12 Cartelera page',
  agentType: 'claude',
  state: 'working',
  toolName: null,
  isLeader: false,
  isMember: true,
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

// Why the default reviewer live: the Codex one has its own key, so it starts beside it.
const defaultReviewer = author({
  paneKey: 'tab:reviewer',
  displayName: 'Bo · CIN-12 review',
  worktree: {
    id: 'repo1::/wt/cin-12-review',
    branch: 'refs/heads/bo/cin-12-review',
    displayName: 'Bo · CIN-12 review'
  },
  review: undefined
})

const machine = {
  cpuCoreCount: 8,
  totalMemory: 64 * 1024 ** 3,
  availableMemory: 40 * 1024 ** 3,
  loadAverage1m: 1
}
const hostRepo = (id: string) => ({
  kind: 'ready',
  repo: { id, displayName: 'cineco', path: '/r', remoteKey: 'github.com/koombea/cineco' }
})

// Why m2 has more room: the Codex reviewer must pass it over for the host with a Codex account.
const leadState = (
  agents: GameAgent[] = [author(), defaultReviewer],
  provider = 'plane',
  paired = true
) =>
  stateWith({
    role: 'lead',
    agents,
    worktree: { id: 'repo1::/repo', path: '/repo', branch: 'main', displayName: 'cineco' },
    lead: { autostart: false, cap: 6, agent: 'claude' },
    project: { reviews: null, todo: { provider, total: 1, url: null, items: [TODO_ITEM] } },
    hosts: [
      { host: 'local', cap: 4, status: 'ok' },
      { host: 'm2', id: 'env_m2', cap: 4, status: 'ok' },
      { host: 'contabo', id: 'env_contabo', cap: 2, status: 'ok' }
    ].slice(0, paired ? 3 : 1),
    hostCapacity: [
      { host: 'local', running: 0, status: 'ok', ...machine },
      { host: 'm2', running: 0, status: 'ok', ...machine, launch: hostRepo('repo_m2') },
      { host: 'contabo', running: 0, status: 'ok', ...machine, launch: hostRepo('repo_c') }
    ].slice(0, paired ? 3 : 1)
  })

const codexReading = (used: number) => ({
  provider: 'codex',
  status: 'ok',
  session: { usedPercent: used, windowMinutes: 300, resetsAt: null, resetDescription: null },
  weekly: { usedPercent: used, windowMinutes: 10080, resetsAt: null, resetDescription: null },
  updatedAt: Date.now(),
  error: null
})

const snapshot = (codex: { id: string; email: string; used: number }[]) =>
  ({
    claude: { accounts: [], activeAccountId: null },
    codex: { accounts: codex.map(({ id, email }) => ({ id, email })), activeAccountId: null },
    rateLimits: {
      claude: null,
      codex: null,
      inactiveClaudeAccounts: [],
      inactiveCodexAccounts: codex.map(({ id, used }) => ({
        accountId: id,
        rateLimits: codexReading(used),
        updatedAt: Date.now(),
        isFetching: false
      }))
    }
  }) as unknown as RuntimeAccountsSnapshot

const HOST_ACCOUNTS: Record<string, RuntimeAccountsSnapshot> = {
  m2: snapshot([]),
  contabo: snapshot([{ id: 'cx_1', email: 'cx@example.com', used: 20 }])
}

// Why the author's account has the most quota: the fallback must still pick the other one.
const CLAUDE_HERE = {
  ...snapshot([]),
  claude: {
    accounts: [
      { id: 'acct_ana', email: 'ana@example.com' },
      { id: 'acct_cy', email: 'cy@example.com' }
    ],
    activeAccountId: null
  },
  rateLimits: {
    ...snapshot([]).rateLimits,
    inactiveClaudeAccounts: [
      { accountId: 'acct_ana', rateLimits: { ...codexReading(5), provider: 'claude' } },
      { accountId: 'acct_cy', rateLimits: { ...codexReading(40), provider: 'claude' } }
    ].map((one) => ({ ...one, updatedAt: Date.now(), isFetching: false }))
  }
}

const HOME_CAPS = [
  ORCHESTRATION_WORKER_LAUNCH_PREFERENCES_RUNTIME_CAPABILITY,
  ORCHESTRATION_WORKER_SETUP_QUEUE_RUNTIME_CAPABILITY,
  GAME_MEMBER_PERMISSION_RUNTIME_CAPABILITY,
  EXCLUDES
]
const STARTS = {
  'game.reviewStarted': { records: 1 },
  'status.get': { capabilities: HOME_CAPS },
  'plane.getWorkItem': { id: 'wi_12', project: { id: 'proj_1', identifier: 'CIN' } },
  'plane.addWorkItemComment': { ok: true },
  'accounts.snapshot': CLAUDE_HERE
}

const capsOf: HostCapabilitiesReader = async () => [TAKES_REVIEW, EXCLUDES]

type Deps = {
  accounts?: Record<string, RuntimeAccountsSnapshot>
  files?: GamePrFilesReader
}

const codexReview = (
  client: RuntimeClient,
  extra: [string, string | boolean][] = [],
  deps: Deps = {}
) => {
  const accounts = deps.accounts ?? HOST_ACCOUNTS
  const accountsOf: HostAccountsReader = async (host) => accounts[host] ?? snapshot([])
  const prFilesOf = deps.files ?? (async () => RISKY_FILES)
  return gameReviewWithCodexHandlers(capsOf, { accountsOf, prFilesOf })['game review']({
    flags: new Map<string, string | boolean>([['target', 'CIN-12'], ['codex', true], ...extra]),
    client,
    cwd: '/repo',
    json: true
  })
}

const paramsOf = (calls: [string, unknown][], method: string) =>
  calls.find(([name]) => name === method)?.[1] as Record<string, unknown> | undefined

describe('orca game review --codex (ORCA-1600)', () => {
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
  })

  afterEach(() => {
    vi.restoreAllMocks()
    process.env = { ...saved }
  })

  it('starts codex beside the default reviewer, on the paired host whose Codex account has quota', async () => {
    const { client, calls } = fakeClient(leadState(), { id: 'run_1' }, STARTS)

    await codexReview(client)

    expect(paramsOf(calls, 'orchestration.workerStart')).toMatchObject({
      on: 'contabo',
      repo: 'id:repo_c',
      name: 'cin-12-codex',
      agent: 'codex',
      baseBranch: 'origin/ana/cin-12',
      remoteAccount: 'cx@example.com'
    })
    expect(paramsOf(calls, 'game.memberRecord')).toMatchObject({
      member: { ticket: 'CIN-12-CODEX' }
    })
    expect(paramsOf(calls, 'game.reviewStarted')).toEqual({
      url: PR_URL,
      headSha: HEAD,
      dispatchId: 'dispatch_1',
      reviewer: 'codex'
    })
    const spec = paramsOf(calls, 'orchestration.taskCreate')?.spec as string
    expect(spec).toContain('You are its second reviewer, on Codex')
    expect(spec).toContain('It touches SSH: look hardest there.')
    expect(spec).toContain('Number each finding F1, F2')
    expect(paramsOf(calls, 'orchestration.taskCreate')?.taskTitle).toMatch(/CIN-12 Codex review$/)
    const { result } = JSON.parse(output.join('\n'))
    expect(result.review).toMatchObject({
      headSha: HEAD,
      gate: 'running',
      areas: ['SSH'],
      where: 'on contabo, a paired host with room and a Codex account with quota'
    })
  })

  it('with no paired host, falls back to a blind same-provider reviewer under the same triage, noted on the ticket', async () => {
    const lonely = leadState([author()], 'plane', false)
    const { client, calls } = fakeClient(lonely, { id: 'run_1' }, STARTS)

    await codexReview(client)

    expect(paramsOf(calls, 'orchestration.workerStart')).toMatchObject({
      name: 'cin-12-review',
      baseBranch: 'origin/ana/cin-12',
      claudeAccountId: 'acct_cy'
    })
    expect(paramsOf(calls, 'orchestration.workerStart')?.agent).not.toBe('codex')
    expect(paramsOf(calls, 'game.memberRecord')).toMatchObject({
      member: { ticket: 'CIN-12-REVIEW' }
    })
    expect(paramsOf(calls, 'game.reviewStarted')).toEqual({
      url: PR_URL,
      headSha: HEAD,
      dispatchId: 'dispatch_1',
      reviewer: 'single'
    })
    const spec = paramsOf(calls, 'orchestration.taskCreate')?.spec as string
    expect(spec).toContain('as a blind judge: work from the diff alone')
    expect(spec).not.toContain('You are its second reviewer')
    expect(spec).toContain('It touches SSH: look hardest there.')
    expect(spec).toContain('Number each finding F1, F2')
    const body = paramsOf(calls, 'plane.addWorkItemComment')?.body as string
    expect(body).toContain('Codex review of PR #41 at a1b2c3d4e5 ran single-provider')
    expect(body).toContain('no paired host with this project has room')
    expect(JSON.parse(output.join('\n')).result.review).toMatchObject({
      headSha: HEAD,
      areas: ['SSH'],
      single: 'no paired host with this project has room'
    })
  })

  it('falls back when every paired Codex account is out of quota, naming each host', async () => {
    const { client, calls } = fakeClient(leadState([author()]), { id: 'run_1' }, STARTS)
    const spent = {
      ...HOST_ACCOUNTS,
      contabo: snapshot([{ id: 'cx_1', email: 'cx@example.com', used: 100 }])
    }

    await codexReview(client, [], { accounts: spent })

    expect(paramsOf(calls, 'orchestration.workerStart')?.name).toBe('cin-12-review')
    expect(paramsOf(calls, 'game.reviewStarted')?.reviewer).toBe('single')
    expect(JSON.parse(output.join('\n')).result.review.single).toBe(
      'm2 has no Codex account; contabo has no Codex account with quota left'
    )
  })

  it('passes over a paired host whose last member start stalled at agent startup, saying which, why and until when (ORCA-1798)', async () => {
    const stalledOnContabo = {
      'game.events': {
        events: [
          {
            at: new Date(Date.now() - 5 * 60_000).toISOString(),
            kind: 'failed',
            ticket: 'CIN-9',
            text: 'member ctx_9 start failed: Agent startup blocked: codex-trust-workspace',
            by: 'lead',
            host: 'contabo'
          }
        ]
      }
    }
    const { client, calls } = fakeClient(
      leadState([author()]),
      { id: 'run_1' },
      { ...STARTS, ...stalledOnContabo }
    )

    await codexReview(client)

    expect(paramsOf(calls, 'orchestration.workerStart')?.name).toBe('cin-12-review')
    expect(JSON.parse(output.join('\n')).result.review.single).toMatch(
      /^m2 has no Codex account; contabo's last member start \(CIN-9\) stopped at agent startup at .+ \(Agent startup blocked: codex-trust-workspace\.\), skipped until .+ or a start on contabo reaches ready$/
    )
  })

  it('refuses the fallback while the default reviewer is live, and says when the note was not recorded', async () => {
    const busy = leadState(undefined, 'plane', false)
    const first = fakeClient(busy, { id: 'run_1' }, STARTS)
    await expect(codexReview(first.client)).rejects.toThrow(/CIN-12-REVIEW/)
    expect(paramsOf(first.calls, 'orchestration.workerStart')).toBeUndefined()

    const jira = fakeClient(leadState([author()], 'jira', false), { id: 'run_1' }, STARTS)
    await codexReview(jira.client)
    expect(paramsOf(jira.calls, 'plane.addWorkItemComment')).toBeUndefined()
    expect(paramsOf(jira.calls, 'game.reviewStarted')?.reviewer).toBe('single')
  })

  it('refuses a PR outside the risky areas, and --any-pr reviews it without reading its files', async () => {
    const { client, calls } = fakeClient(leadState(), { id: 'run_1' }, STARTS)
    const files = vi.fn(async () => ['src/renderer/src/components/sidebar/row.tsx'])

    await expect(codexReview(client, [], { files })).rejects.toThrow(
      'PR #41 touches none of the risky areas a Codex review is for'
    )
    expect(files).toHaveBeenCalledWith({ cwd: '/repo', ref: 'pull/41/head', headSha: HEAD })
    expect(paramsOf(calls, 'orchestration.workerStart')).toBeUndefined()

    files.mockClear()
    await codexReview(client, [['any-pr', true]], { files })
    expect(files).not.toHaveBeenCalled()
    expect(paramsOf(calls, 'orchestration.workerStart')).toMatchObject({ on: 'contabo' })
  })

  it("secondReview's automatic start skips a PR outside the risky areas and starts nothing (ORCA-1615)", async () => {
    const { client, calls } = fakeClient(leadState(), { id: 'run_1' }, STARTS)
    const deps = gameCodexReviewDepsOf(capsOf, {
      prFilesOf: async () => ['src/renderer/src/components/sidebar/row.tsx']
    })
    const flags = new Map<string, string | boolean>([['target', 'CIN-12']])

    expect(await startGameCodexReview({ flags, client, cwd: '/repo' }, deps, true)).toEqual({
      kind: 'unrisky'
    })
    expect(paramsOf(calls, 'orchestration.workerStart')).toBeUndefined()
  })

  it('refuses when the files cannot be read, and refuses --agent or --on', async () => {
    const { client, calls } = fakeClient(leadState(), { id: 'run_1' }, STARTS)
    const broken: GamePrFilesReader = async () => {
      throw new Error('fatal: not a git repository')
    }

    await expect(codexReview(client, [], { files: broken })).rejects.toThrow(
      'Orca could not read the files of PR #41 here (fatal: not a git repository); pass --any-pr'
    )
    for (const extra of [
      ['agent', 'claude'],
      ['on', 'local']
    ] as [string, string][]) {
      await expect(codexReview(client, [extra])).rejects.toThrow(
        '--codex runs codex on a paired host it picks itself; leave --agent and --on out.'
      )
    }
    expect(paramsOf(calls, 'orchestration.workerStart')).toBeUndefined()
  })
})

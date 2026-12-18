import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { TODO_ITEM, fakeClient, stateWith } from './orchestrator-game-launch-test-fixtures'
import { gameReviewHandlers } from './orchestrator-game-review'
import type { HostCapabilitiesReader } from './orchestrator-game-review-host'
import type { RuntimeClient } from '../runtime-client'
import type { GameAgent } from '../../shared/orchestrator-game-state'
import {
  GAME_MEMBER_MCP_SERVERS_ACCOUNT_INPUTS_RUNTIME_CAPABILITY as MCP_EXCLUDES,
  ORCHESTRATION_FEDERATION_MEMBER_ACCOUNT_EXCLUDED_RUNTIME_CAPABILITY as EXCLUDES,
  ORCHESTRATION_WORKER_DONE_REVIEW_RUNTIME_CAPABILITY as TAKES_REVIEW,
  ORCHESTRATION_WORKER_LAUNCH_PREFERENCES_RUNTIME_CAPABILITY,
  ORCHESTRATION_WORKER_SETUP_QUEUE_RUNTIME_CAPABILITY,
  GAME_MEMBER_PERMISSION_RUNTIME_CAPABILITY
} from '../../shared/protocol-version'

const PR_URL = 'https://github.com/koombea/cineco/pull/41'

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
    headSha: 'a1b2c3d4e5f6',
    gate: 'none'
  },
  ...overrides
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

// Why two paired hosts with room: the reviewer must pass over the one that cannot take its verdict.
const leadState = (agents: GameAgent[] = [author()]) =>
  stateWith({
    role: 'lead',
    agents,
    worktree: { id: 'repo1::/repo', path: '/repo', branch: 'main', displayName: 'cineco' },
    lead: { autostart: false, cap: 6, agent: 'claude' },
    project: { reviews: null, todo: { provider: 'jira', total: 1, url: null, items: [TODO_ITEM] } },
    hosts: [
      { host: 'local', cap: 2, status: 'ok' },
      { host: 'old-mac', id: 'env_old', cap: 4, status: 'ok' },
      { host: 'm2', id: 'env_m2', cap: 3, status: 'ok' }
    ],
    hostCapacity: [
      { host: 'local', running: 1, status: 'ok', ...machine },
      { host: 'old-mac', running: 0, status: 'ok', ...machine, launch: hostRepo('repo_old') },
      { host: 'm2', running: 0, status: 'ok', ...machine, launch: hostRepo('repo_m2') }
    ]
  })

const reading = {
  status: 'ok',
  session: { usedPercent: 10 },
  weekly: { usedPercent: 10 },
  error: null
}
const ACCOUNTS = {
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
      rateLimits: { ...reading, updatedAt: Date.now() },
      updatedAt: Date.now(),
      isFetching: false
    })),
    inactiveCodexAccounts: []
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
  'accounts.snapshot': ACCOUNTS,
  'status.get': { capabilities: HOME_CAPS }
}

const CAPS: Record<string, string[]> = { 'old-mac': [], m2: [TAKES_REVIEW, EXCLUDES] }
const capsOf: HostCapabilitiesReader = async (host) => CAPS[host] ?? []

const review = (client: RuntimeClient, extra: [string, string][] = [], caps = capsOf) =>
  gameReviewHandlers(caps)['game review']({
    flags: new Map([['target', 'CIN-12'], ...extra]),
    client,
    cwd: '/repo',
    json: true
  })

const workerStartOf = (calls: [string, unknown][]) =>
  calls.find(([name]) => name === 'orchestration.workerStart')?.[1] as
    | Record<string, unknown>
    | undefined

// Why recent: a start block expires 30 minutes after the stall.
const MINUTES_AGO = new Date(Date.now() - 5 * 60_000).toISOString()

describe('orca game review placement (ORCA-1516)', () => {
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

  it('starts on a paired host with room that takes the verdict, passing over an older one, and says why', async () => {
    const { client, calls } = fakeClient(leadState(), { id: 'run_1' }, STARTS)

    await review(client)

    expect(workerStartOf(calls)).toMatchObject({
      on: 'm2',
      repo: 'id:repo_m2',
      baseBranch: 'origin/ana/cin-12'
    })
    expect(output.join('\n')).toContain("on m2, a paired host with room that is not the author's")
  })

  it("never picks the author's own host", async () => {
    const remoteAuthor = author({ remote: { host: 'm2', stateKnown: true } })
    const { client, calls } = fakeClient(leadState([remoteAuthor]), { id: 'run_1' }, STARTS)

    await review(client)

    expect(workerStartOf(calls)).not.toHaveProperty('on')
    expect(output.join('\n')).toContain(
      "on this Orca: old-mac does not take a reviewer's verdict on its worker_done"
    )
  })

  it('stays on this Orca, and says so, when no paired host takes the verdict', async () => {
    const { client, calls } = fakeClient(leadState(), { id: 'run_1' }, STARTS)

    await review(client, [], async () => [])

    expect(workerStartOf(calls)).toMatchObject({ worktree: 'new-child', name: 'cin-12-review' })
    expect(output.join('\n')).toContain(
      "on this Orca: old-mac does not take a reviewer's verdict on its worker_done; m2 does not"
    )
  })

  it('refuses --on a host that does not take the verdict, before anything starts', async () => {
    const { client, calls } = fakeClient(leadState())

    await expect(review(client, [['on', 'old-mac']])).rejects.toThrow(
      /old-mac does not take a reviewer's verdict/
    )
    expect(workerStartOf(calls)).toBeUndefined()
  })

  // Why: on 2026-12-16 game review kept placing ORCA-1773-REVIEW on m1 after every m1 start stalled on a trust prompt.
  const stalledOnM2 = {
    'game.events': {
      events: [
        {
          at: MINUTES_AGO,
          kind: 'failed',
          ticket: 'CIN-9',
          text: 'member ctx_9 start failed: Agent startup blocked: claude-folder-trust-prompt. Claude Code is asking whether to trust this folder.',
          by: 'lead',
          host: 'm2'
        }
      ]
    }
  }

  it('passes over a paired host whose last member start stopped at agent startup, and says why (ORCA-1798)', async () => {
    const { client, calls } = fakeClient(
      leadState(),
      { id: 'run_1' },
      { ...STARTS, ...stalledOnM2 }
    )

    await review(client)

    expect(workerStartOf(calls)).not.toHaveProperty('on')
    expect(output.join('\n')).toMatch(
      /m2's last member start \(CIN-9\) stopped at agent startup at .+, skipped until .+ or a start on m2 reaches ready/
    )
  })

  it('refuses --on that host until --past-start-block says why (ORCA-1798)', async () => {
    const refused = fakeClient(leadState(), { id: 'run_1' }, { ...STARTS, ...stalledOnM2 })
    await expect(review(refused.client, [['on', 'm2']])).rejects.toThrow(
      /^m2's last member start \(CIN-9\) stopped at agent startup at .*--past-start-block "<why>", or on another host\.$/
    )
    expect(workerStartOf(refused.calls)).toBeUndefined()

    const warn = vi.spyOn(console, 'error').mockImplementation(() => {})
    const { client, calls } = fakeClient(
      leadState(),
      { id: 'run_1' },
      { ...STARTS, ...stalledOnM2 }
    )
    await review(client, [
      ['on', 'm2'],
      ['past-start-block', 'trust accepted on m2']
    ])
    expect(warn).toHaveBeenCalledWith(
      'Starting on a host that stalled its last start: trust accepted on m2'
    )
    expect(workerStartOf(calls)).toMatchObject({ on: 'm2' })
  })

  it("refuses --on the author's host unless another account is named there", async () => {
    const remoteAuthor = author({ remote: { host: 'm2', stateKnown: true } })
    const { client, calls } = fakeClient(leadState([remoteAuthor]))

    await expect(review(client, [['on', 'm2']])).rejects.toThrow(/name another account there/)
    await expect(
      review(client, [
        ['on', 'm2'],
        ['account', 'ana@example.com']
      ])
    ).rejects.toThrow(/name another account there/)
    expect(workerStartOf(calls)).toBeUndefined()
  })

  describe("keeps a paired host's reviewer off the author's account (ORCA-1524)", () => {
    // Why the author's email is m2's freest account: auto there would pick it without the exclusion.
    it("hands the paired host the author's email to exclude, and says so", async () => {
      const { client, calls } = fakeClient(
        leadState(),
        { id: 'run_1' },
        {
          ...STARTS,
          'orchestration.workerStart': {
            runId: 'run_1',
            taskId: 'task_1',
            dispatchId: 'dispatch_1',
            state: 'ready',
            effects: [],
            residualResources: [],
            account: { provider: 'claude', email: 'cy@example.com' }
          }
        }
      )

      await review(client)

      expect(workerStartOf(calls)).toMatchObject({
        on: 'm2',
        remoteAccount: 'auto',
        remoteExcludedAccounts: ['ana@example.com']
      })
      const { result } = JSON.parse(output.join('\n'))
      expect(result.account).toBe('cy@example.com')
      expect(result.review.where).toBe(
        "on m2, a paired host with room that is not the author's and keeps it off the author's account ana@example.com"
      )
    })

    describe('the MCP pre-check asks about the account the start would pick (ORCA-1624)', () => {
      const needsTambora = {
        ...leadState(),
        lead: { ...leadState().lead, mcpServers: ['tambora'] }
      }
      const inventory = {
        checked: true,
        servers: ['tambora'],
        connectors: [],
        account: 'cy@example.com'
      }
      const mcpCheckOf = (calls: [string, unknown][]) =>
        calls.find(([name]) => name === 'game.memberMcpServers')?.[1]

      it("sends the author's email the start excludes", async () => {
        const { client, calls } = fakeClient(
          needsTambora,
          { id: 'run_1' },
          {
            ...STARTS,
            'status.get': { capabilities: [...HOME_CAPS, MCP_EXCLUDES] },
            'game.memberMcpServers': inventory
          }
        )

        await review(client)

        expect(mcpCheckOf(calls)).toEqual({
          agent: 'claude',
          repo: 'id:repo_m2',
          on: 'm2',
          account: 'auto',
          excludedAccounts: ['ana@example.com']
        })
        expect(workerStartOf(calls)).toMatchObject({ remoteExcludedAccounts: ['ana@example.com'] })
      })

      it('warns by name, without asking, when this Orca would drop the exclusion', async () => {
        const warnings: string[] = []
        vi.spyOn(console, 'error').mockImplementation((line: string) => {
          warnings.push(line)
        })
        const { client, calls } = fakeClient(
          needsTambora,
          { id: 'run_1' },
          { ...STARTS, 'game.memberMcpServers': inventory }
        )

        await review(client)

        expect(mcpCheckOf(calls)).toBeUndefined()
        expect(warnings).toContainEqual(
          "Warning: CIN-12-REVIEW: could not check MCP servers tambora (this Orca cannot keep a paired host's account pick off ana@example.com; update or restart Orca); launching anyway."
        )
        expect(workerStartOf(calls)).toMatchObject({ remoteExcludedAccounts: ['ana@example.com'] })
      })
    })

    it('passes over a host that would drop the exclusion, and says why', async () => {
      const { client, calls } = fakeClient(leadState(), { id: 'run_1' }, STARTS)

      await review(client, [], async (host) => (host === 'm2' ? [TAKES_REVIEW] : []))

      expect(workerStartOf(calls)).not.toHaveProperty('on')
      expect(workerStartOf(calls)).not.toHaveProperty('remoteExcludedAccounts')
      expect(output.join('\n')).toContain(
        "m2 cannot keep its account pick off the author's ana@example.com"
      )
    })

    it('refuses --on a host that would drop the exclusion, before anything starts', async () => {
      const { client, calls } = fakeClient(leadState(), { id: 'run_1' }, STARTS)

      await expect(review(client, [['on', 'm2']], async () => [TAKES_REVIEW])).rejects.toThrow(
        /m2 cannot keep its account pick off the author's ana@example.com/
      )
      expect(workerStartOf(calls)).toBeUndefined()
    })

    it('refuses a paired host when this Orca cannot hand it the exclusion', async () => {
      const { client, calls } = fakeClient(
        leadState(),
        { id: 'run_1' },
        {
          ...STARTS,
          'status.get': { capabilities: HOME_CAPS.filter((one) => one !== EXCLUDES) }
        }
      )

      await expect(review(client)).rejects.toThrow(
        /cannot keep a paired host's member off ana@example.com/
      )
      expect(workerStartOf(calls)).toBeUndefined()
    })
  })
})

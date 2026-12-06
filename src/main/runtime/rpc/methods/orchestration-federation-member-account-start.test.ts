import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { RuntimeRpcResponse } from '../../../../shared/runtime-rpc-envelope'
import { ORCHESTRATION_FEDERATION_MEMBER_ACCOUNT_RUNTIME_CAPABILITY } from '../../../../shared/protocol-version'
import { OrcaRuntimeService } from '../../orca-runtime'
import { OrchestrationDb } from '../../orchestration/db'
import type { OrchestrationEnvironmentTransport } from '../../orchestration/environment-transport'
import { RpcDispatcher } from '../dispatcher'
import { ORCHESTRATION_METHODS } from './orchestration'
import { createFederationWorkerStartRequest as startRequest } from './orchestration-federation-test-request'
import { configureWorkerRuntime } from './orchestration-federation-worker-runtime-mocks'

const NOW = Date.now()

const window = (usedPercent: number) => ({
  usedPercent,
  windowMinutes: 300,
  resetsAt: NOW + 3_600_000,
  resetDescription: null
})

const limits = (usedPercent: number) => ({
  status: 'ok',
  session: window(usedPercent),
  weekly: null,
  updatedAt: NOW,
  error: null,
  source: 'api'
})

// Why: the host roster the remote resolves against; the home never sees these ids.
const WORKER_ACCOUNTS = {
  claude: {
    accounts: [
      {
        id: 'imac-ana',
        email: 'ana@koombea.com',
        authMethod: 'subscription-oauth'
      },
      {
        id: 'imac-ops',
        email: 'ops@netsat.co',
        authMethod: 'subscription-oauth'
      }
    ],
    activeAccountId: 'imac-ops'
  },
  codex: { accounts: [], activeAccountId: null },
  rateLimits: {
    claude: limits(5),
    codex: null,
    inactiveClaudeAccounts: [{ accountId: 'imac-ana', rateLimits: limits(40) }],
    inactiveCodexAccounts: []
  }
}

// Why: a home that lets an account reach an old host would start it on that host's login (ORCA-798).
describe('remote member accounts across hosts (ORCA-798)', () => {
  let homeDb: OrchestrationDb
  let workerDb: OrchestrationDb
  let homeRuntime: OrcaRuntimeService
  let workerRuntime: OrcaRuntimeService
  let homeDispatcher: RpcDispatcher
  let workerCapabilities: string[]
  let attachParams: Record<string, unknown>[]

  beforeEach(() => {
    homeDb = new OrchestrationDb(':memory:')
    workerDb = new OrchestrationDb(':memory:')
    workerRuntime = new OrcaRuntimeService()
    workerRuntime.setOrchestrationDb(workerDb)
    configureWorkerRuntime(workerRuntime)
    vi.spyOn(workerRuntime, 'getAccountsSnapshot').mockReturnValue(WORKER_ACCOUNTS as never)
    const workerDispatcher = new RpcDispatcher({
      runtime: workerRuntime,
      methods: ORCHESTRATION_METHODS
    })
    workerCapabilities = [...(workerRuntime.getStatus().capabilities ?? [])]
    attachParams = []
    const transport: OrchestrationEnvironmentTransport = {
      resolve: () => ({
        environmentId: 'environment_imac',
        name: 'imac',
        peerFingerprint: 'imac_peer_fingerprint'
      }),
      call: async (_selector, method, params, _timeoutMs, envelope) => {
        if (method === 'status.get') {
          return {
            id: 'status',
            ok: true,
            result: {
              ...workerRuntime.getStatus(),
              capabilities: workerCapabilities
            },
            _meta: { runtimeId: workerRuntime.getRuntimeId() }
          }
        }
        if (method === 'orchestration.federationAttachStart') {
          attachParams.push({ ...(params as Record<string, unknown>) })
        }
        return (await workerDispatcher.dispatch({
          id: `remote_${method}`,
          authToken: 'run-home-device-token',
          method,
          params,
          orchestrationContractVersion: envelope?.orchestrationContractVersion,
          orchestrationRequestId: envelope?.orchestrationRequestId,
          orchestrationCapability: envelope?.orchestrationCapability
        })) as RuntimeRpcResponse<unknown>
      }
    }
    homeRuntime = new OrcaRuntimeService(null, undefined, {
      orchestrationEnvironmentTransport: transport
    })
    homeRuntime.setOrchestrationDb(homeDb)
    homeDispatcher = new RpcDispatcher({
      runtime: homeRuntime,
      methods: ORCHESTRATION_METHODS
    })
    vi.spyOn(homeRuntime, 'getTerminalPaneKey').mockImplementation((handle) =>
      handle === 'term_coord' ? 'tab_coord:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' : null
    )
  })

  afterEach(() => {
    homeRuntime.stopOrchestrationFederationRelay()
    homeDb.close()
    workerDb.close()
    vi.restoreAllMocks()
  })

  function createHomeTask() {
    const run = homeDb.createRun({
      objective: 'Members on the iMac',
      coordinatorHandle: 'term_coord',
      coordinatorPaneKey: 'tab_coord:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa'
    })
    return homeDb.createTask({ spec: 'Member work', runId: run.id })
  }

  const claudeStart = (taskId: string, overrides: Record<string, unknown> = {}) =>
    startRequest(taskId, { agent: 'claude', game: true, ...overrides })

  const NO_ACCOUNTS = {
    claude: { accounts: [], activeAccountId: null },
    codex: { accounts: [], activeAccountId: null },
    rateLimits: {
      claude: null,
      codex: null,
      inactiveClaudeAccounts: [],
      inactiveCodexAccounts: []
    }
  }
  const dropCapabilities = (...dropped: string[]) => {
    workerCapabilities = workerCapabilities.filter((one) => !dropped.includes(one))
  }

  it('advertises the member-account capability on a current build', () => {
    expect(workerRuntime.getStatus().capabilities).toContain(
      ORCHESTRATION_FEDERATION_MEMBER_ACCOUNT_RUNTIME_CAPABILITY
    )
  })

  it('pins a named account the remote resolves from its own roster', async () => {
    const task = createHomeTask()

    const response = await homeDispatcher.dispatch(
      claudeStart(task.id, { remoteAccount: 'ana@koombea.com' })
    )

    expect(response).toMatchObject({
      ok: true,
      result: {
        state: 'ready',
        account: { provider: 'claude', email: 'ana@koombea.com' }
      }
    })
    expect(attachParams[0]).toMatchObject({ account: 'ana@koombea.com' })
    expect(JSON.stringify(attachParams[0])).not.toContain('AccountId')
    expect(workerRuntime.createManagedWorktree).toHaveBeenCalledWith(
      expect.objectContaining({ claudeAccountId: 'imac-ana' })
    )
    expect(JSON.stringify(response)).not.toContain('imac-ana')
  })

  it('refuses an email the remote does not have and starts nothing there', async () => {
    const task = createHomeTask()

    const response = await homeDispatcher.dispatch(
      claudeStart(task.id, { remoteAccount: 'nobody@koombea.com' })
    )

    expect(response).toMatchObject({
      ok: true,
      result: { state: 'failed', refusal: { code: 'invalid_argument' } }
    })
    expect(JSON.stringify(response)).toContain('nobody@koombea.com is not a Claude account')
    expect(workerRuntime.createManagedWorktree).not.toHaveBeenCalled()
  })

  // Why (ORCA-1027): the host says "this host", so a lead reading the failure could not tell which one lacked the account.
  it('names the host that refused and the account it lacks in the failure', async () => {
    const task = createHomeTask()

    const response = await homeDispatcher.dispatch(
      claudeStart(task.id, { remoteAccount: 'scloud@netsat.co' })
    )

    const result = (response as { result: { lastError: string; dispatchId: string } }).result
    expect(result.lastError).toMatch(/^imac refused the start: scloud@netsat\.co is not a Claude/)
    expect(homeDb.getWorkerDispatch(result.dispatchId)?.last_error).toBe(result.lastError)
  })

  it('refuses an account for a remote older than member accounts by name', async () => {
    workerCapabilities = workerCapabilities.filter(
      (capability) => capability !== ORCHESTRATION_FEDERATION_MEMBER_ACCOUNT_RUNTIME_CAPABILITY
    )
    const task = createHomeTask()

    const response = await homeDispatcher.dispatch(
      claudeStart(task.id, { remoteAccount: 'ana@koombea.com' })
    )

    expect(response).toMatchObject({
      ok: false,
      error: { code: 'capability_unsupported' }
    })
    expect(JSON.stringify(response)).toContain(
      ORCHESTRATION_FEDERATION_MEMBER_ACCOUNT_RUNTIME_CAPABILITY
    )
    expect(attachParams).toHaveLength(0)
  })

  it('reports the email auto picked on the remote', async () => {
    const task = createHomeTask()

    const response = await homeDispatcher.dispatch(claudeStart(task.id, { remoteAccount: 'auto' }))

    expect(response).toMatchObject({
      ok: true,
      result: {
        state: 'ready',
        account: { provider: 'claude', email: 'ops@netsat.co' }
      }
    })
    expect(workerRuntime.createManagedWorktree).toHaveBeenCalledWith(
      expect.objectContaining({ claudeAccountId: 'imac-ops' })
    )
  })

  it('refuses a remote account without --on', async () => {
    const task = createHomeTask()

    const response = await homeDispatcher.dispatch(
      claudeStart(task.id, { on: undefined, remoteAccount: 'ana@koombea.com' })
    )

    expect(response).toMatchObject({
      ok: false,
      error: { code: 'invalid_argument' }
    })
  })

  it('still refuses a home account id with --on', async () => {
    const task = createHomeTask()

    const response = await homeDispatcher.dispatch(
      claudeStart(task.id, { claudeAccountId: 'home-ana' })
    )

    expect(response).toMatchObject({
      ok: false,
      error: { code: 'invalid_argument' }
    })
    expect(attachParams).toHaveLength(0)
  })

  describe('with orchestrator.accounts unset (ORCA-891)', () => {
    const unset = { remoteAccount: 'auto', remoteAccountByDefault: true }

    it('lands on the freest managed account of the host', async () => {
      const response = await homeDispatcher.dispatch(claudeStart(createHomeTask().id, unset))

      expect(response).toMatchObject({
        ok: true,
        result: { state: 'ready', account: { provider: 'claude', email: 'ops@netsat.co' } }
      })
      expect(JSON.stringify(response)).not.toContain('globalLogin')
      expect(workerRuntime.createManagedWorktree).toHaveBeenCalledWith(
        expect.objectContaining({ claudeAccountId: 'imac-ops' })
      )
    })

    it("runs on the host's global login when it has no managed account, and says so", async () => {
      vi.mocked(workerRuntime.getAccountsSnapshot).mockReturnValue(NO_ACCOUNTS as never)

      const response = await homeDispatcher.dispatch(claudeStart(createHomeTask().id, unset))

      expect(response).toMatchObject({
        ok: true,
        result: { state: 'ready', globalLogin: 'no_account' }
      })
      expect(attachParams[0]).toMatchObject({ account: 'auto' })
      expect(workerRuntime.createManagedWorktree).toHaveBeenCalledWith(
        expect.not.objectContaining({ claudeAccountId: expect.anything() })
      )
    })

    it('refuses a second member while one holds the host global login', async () => {
      vi.mocked(workerRuntime.getAccountsSnapshot).mockReturnValue(NO_ACCOUNTS as never)
      vi.spyOn(workerRuntime, 'federatedMembersOnGlobalLogin').mockResolvedValue(['Ana · CIN-11'])

      const response = await homeDispatcher.dispatch(claudeStart(createHomeTask().id, unset))

      expect(response).toMatchObject({
        ok: true,
        result: { state: 'failed', refusal: { code: 'global_login_taken' } }
      })
      expect(JSON.stringify(response)).toContain('Ana · CIN-11')
      expect(workerRuntime.createManagedWorktree).not.toHaveBeenCalled()
    })

    it('keeps a host that cannot pick an account on its global login, and says so', async () => {
      dropCapabilities(ORCHESTRATION_FEDERATION_MEMBER_ACCOUNT_RUNTIME_CAPABILITY)

      const response = await homeDispatcher.dispatch(claudeStart(createHomeTask().id, unset))

      expect(response).toMatchObject({
        ok: true,
        result: { state: 'ready', globalLogin: 'older_host' }
      })
      expect(attachParams[0]).not.toHaveProperty('account')
    })

    it('still refuses accounts: auto on a host older than member accounts', async () => {
      dropCapabilities(ORCHESTRATION_FEDERATION_MEMBER_ACCOUNT_RUNTIME_CAPABILITY)

      const response = await homeDispatcher.dispatch(
        claudeStart(createHomeTask().id, { remoteAccount: 'auto' })
      )

      expect(response).toMatchObject({ ok: false, error: { code: 'capability_unsupported' } })
      expect(attachParams).toHaveLength(0)
    })
  })

  describe("with an orchestrator.accounts list, on the host's own roster (ORCA-891)", () => {
    const ALLOWED_CAPABILITY = 'orchestration.federation-member-account-allowed.v1'
    const listed = (...allowed: string[]) => ({
      remoteAccount: 'auto',
      remoteAllowedAccounts: allowed
    })

    it('advertises that it limits auto to the list', () => {
      expect(workerRuntime.getStatus().capabilities).toContain(ALLOWED_CAPABILITY)
    })

    it('picks only from the accounts the list allows, though another is freer', async () => {
      const response = await homeDispatcher.dispatch(
        claudeStart(createHomeTask().id, listed('ANA@koombea.com'))
      )

      expect(response).toMatchObject({
        ok: true,
        result: { state: 'ready', account: { provider: 'claude', email: 'ana@koombea.com' } }
      })
      expect(attachParams[0]).toMatchObject({
        account: 'auto',
        allowedAccounts: ['ANA@koombea.com']
      })
    })

    it.each([
      ['other accounts', WORKER_ACCOUNTS],
      ['no account', NO_ACCOUNTS]
    ])('refuses, never the global login, on a host with %s', async (_label, roster) => {
      vi.mocked(workerRuntime.getAccountsSnapshot).mockReturnValue(roster as never)

      const response = await homeDispatcher.dispatch(
        claudeStart(createHomeTask().id, listed('cy@koombea.com'))
      )

      expect(response).toMatchObject({
        ok: true,
        result: { state: 'failed', refusal: { code: 'accounts_unusable' } }
      })
      expect(JSON.stringify(response)).toContain('cy@koombea.com')
      expect(workerRuntime.createManagedWorktree).not.toHaveBeenCalled()
    })

    it('refuses by name a host that would pick from all of its accounts', async () => {
      dropCapabilities(ALLOWED_CAPABILITY)

      const response = await homeDispatcher.dispatch(
        claudeStart(createHomeTask().id, listed('ana@koombea.com'))
      )

      expect(response).toMatchObject({ ok: false, error: { code: 'capability_unsupported' } })
      expect(JSON.stringify(response)).toContain(ALLOWED_CAPABILITY)
      expect(attachParams).toHaveLength(0)
    })

    it("skips an account one of the host's own members stopped on a limit", async () => {
      vi.spyOn(workerRuntime, 'gameAgentsOnAccounts').mockResolvedValue([
        {
          paneKey: 'tab:9',
          displayName: 'CIN-9',
          agentType: 'claude',
          state: 'done',
          toolName: null,
          isLeader: false,
          isMember: true,
          account: { provider: 'claude', id: 'imac-ops', email: 'ops@netsat.co' },
          limit: { resetsAt: NOW + 3_600_000 }
        }
      ])

      const response = await homeDispatcher.dispatch(
        claudeStart(createHomeTask().id, { remoteAccount: 'auto' })
      )

      expect(response).toMatchObject({
        ok: true,
        result: { state: 'ready', account: { provider: 'claude', email: 'ana@koombea.com' } }
      })
    })
  })

  // Why: a remote host's cache is often empty for accounts the home reads fine (ORCA-1028).
  describe('with no usage reading on the host (ORCA-1028)', () => {
    const READINGS_CAPABILITY = 'orchestration.federation-member-account-readings.v1'
    const UNREAD = {
      ...WORKER_ACCOUNTS,
      rateLimits: {
        ...WORKER_ACCOUNTS.rateLimits,
        claude: null,
        inactiveClaudeAccounts: [
          {
            accountId: 'imac-ana',
            rateLimits: { ...limits(0), status: 'error', session: null, error: 'throttled' }
          }
        ]
      }
    }
    const HOME_READS_ANA = {
      claude: {
        accounts: [
          { id: 'home-ana', email: 'ana@koombea.com', authMethod: 'subscription-oauth' },
          { id: 'home-ops', email: 'OPS@netsat.co', authMethod: 'subscription-oauth' }
        ],
        activeAccountId: 'home-ana'
      },
      codex: { accounts: [], activeAccountId: null },
      rateLimits: {
        claude: limits(12),
        codex: null,
        inactiveClaudeAccounts: [{ accountId: 'home-ops', rateLimits: limits(60) }],
        inactiveCodexAccounts: []
      }
    }
    let refreshes: ReturnType<typeof vi.spyOn>

    beforeEach(() => {
      vi.mocked(workerRuntime.getAccountsSnapshot).mockReturnValue(UNREAD as never)
      refreshes = vi.spyOn(workerRuntime, 'refreshAccountsForMobile').mockResolvedValue()
    })

    it('refuses auto instead of launching on an unverified account, after one refresh', async () => {
      const response = await homeDispatcher.dispatch(
        claudeStart(createHomeTask().id, { remoteAccount: 'auto' })
      )

      expect(response).toMatchObject({
        ok: true,
        result: { state: 'failed', refusal: { code: 'accounts_unusable' } }
      })
      expect(JSON.stringify(response)).toContain('unverified')
      // Why: a failed read caches a quota with no windows, which the old `quota === null` check skipped.
      expect(refreshes).toHaveBeenCalledTimes(1)
      expect(workerRuntime.createManagedWorktree).not.toHaveBeenCalled()
    })

    it("picks from the home's reading of the same email, without a refresh", async () => {
      vi.spyOn(homeRuntime, 'getAccountsSnapshot').mockReturnValue(HOME_READS_ANA as never)

      const response = await homeDispatcher.dispatch(
        claudeStart(createHomeTask().id, { remoteAccount: 'auto' })
      )

      expect(response).toMatchObject({
        ok: true,
        result: { state: 'ready', account: { provider: 'claude', email: 'ana@koombea.com' } }
      })
      expect(attachParams[0]?.accountReadings).toEqual([
        {
          provider: 'claude',
          email: 'ana@koombea.com',
          session: { usedPercent: 12, resetsAt: NOW + 3_600_000 },
          weekly: null
        },
        {
          provider: 'claude',
          email: 'OPS@netsat.co',
          session: { usedPercent: 60, resetsAt: NOW + 3_600_000 },
          weekly: null
        }
      ])
      expect(JSON.stringify(attachParams[0])).not.toContain('home-')
      expect(refreshes).not.toHaveBeenCalled()
    })

    it("keeps the host's own reading over the home's", async () => {
      vi.spyOn(homeRuntime, 'getAccountsSnapshot').mockReturnValue({
        ...HOME_READS_ANA,
        claude: {
          accounts: [{ id: 'home-ops', email: 'ops@netsat.co', authMethod: 'subscription-oauth' }],
          activeAccountId: 'home-ops'
        }
      } as never)
      vi.mocked(workerRuntime.getAccountsSnapshot).mockReturnValue({
        ...UNREAD,
        rateLimits: { ...UNREAD.rateLimits, claude: limits(100) }
      } as never)

      const response = await homeDispatcher.dispatch(
        claudeStart(createHomeTask().id, { remoteAccount: 'auto' })
      )

      expect(response).toMatchObject({
        ok: true,
        result: { state: 'failed', refusal: { code: 'accounts_unusable' } }
      })
    })

    describe('on accounts that launch on a long-lived token (ORCA-1506)', () => {
      const TOKEN_ACCOUNTS = {
        ...UNREAD,
        claude: {
          ...UNREAD.claude,
          accounts: UNREAD.claude.accounts.map((account) => ({
            ...account,
            longLivedTokenSetAt: NOW - 3_600_000
          }))
        }
      }
      const checked = (state: 'verified' | 'rejected') => ({
        ...TOKEN_ACCOUNTS,
        rateLimits: {
          ...TOKEN_ACCOUNTS.rateLimits,
          claudeAccountAuth: [
            {
              accountId: 'imac-ana',
              state: 'unverified',
              checkedAt: null,
              failure: null,
              undecided: null,
              undecidedAt: null,
              checking: false,
              token: { state, checkedAt: NOW }
            }
          ]
        }
      })

      it('launches on the account whose token the refresh verified, and names its email', async () => {
        vi.mocked(workerRuntime.getAccountsSnapshot).mockReturnValue(TOKEN_ACCOUNTS as never)
        refreshes.mockImplementation(async () => {
          vi.mocked(workerRuntime.getAccountsSnapshot).mockReturnValue(checked('verified') as never)
        })

        const response = await homeDispatcher.dispatch(
          claudeStart(createHomeTask().id, { remoteAccount: 'auto' })
        )

        expect(response).toMatchObject({
          ok: true,
          result: { state: 'ready', account: { provider: 'claude', email: 'ana@koombea.com' } }
        })
        expect(workerRuntime.createManagedWorktree).toHaveBeenCalledWith(
          expect.objectContaining({ claudeAccountId: 'imac-ana' })
        )
      })

      it('never picks a token the models check rejected', async () => {
        vi.mocked(workerRuntime.getAccountsSnapshot).mockReturnValue(checked('rejected') as never)

        const response = await homeDispatcher.dispatch(
          claudeStart(createHomeTask().id, { remoteAccount: 'auto' })
        )

        expect(response).toMatchObject({
          ok: true,
          result: { state: 'failed', refusal: { code: 'accounts_unusable' } }
        })
        expect(workerRuntime.createManagedWorktree).not.toHaveBeenCalled()
      })
    })

    it('sends no readings to a host that would drop them', async () => {
      vi.spyOn(homeRuntime, 'getAccountsSnapshot').mockReturnValue(HOME_READS_ANA as never)
      dropCapabilities(READINGS_CAPABILITY)

      await homeDispatcher.dispatch(claudeStart(createHomeTask().id, { remoteAccount: 'auto' }))

      expect(attachParams[0]).toMatchObject({ account: 'auto' })
      expect(attachParams[0]).not.toHaveProperty('accountReadings')
    })
  })

  describe("a reviewer kept off its author's account (ORCA-1524)", () => {
    const EXCLUDED_CAPABILITY = 'orchestration.federation-member-account-excluded.v1'
    // Why ana is the freest: auto on this roster would pick the author's account without the exclusion.
    const ANA_FREEST = {
      ...WORKER_ACCOUNTS,
      rateLimits: {
        ...WORKER_ACCOUNTS.rateLimits,
        claude: limits(40),
        inactiveClaudeAccounts: [{ accountId: 'imac-ana', rateLimits: limits(5) }]
      }
    }
    const reviewer = (account = 'auto') => ({
      remoteAccount: account,
      remoteExcludedAccounts: ['ANA@koombea.com']
    })

    beforeEach(() => {
      vi.mocked(workerRuntime.getAccountsSnapshot).mockReturnValue(ANA_FREEST as never)
    })

    it('advertises that it keeps a member off the excluded accounts', () => {
      expect(workerRuntime.getStatus().capabilities).toContain(EXCLUDED_CAPABILITY)
    })

    it("picks another account though the author's is the freest", async () => {
      const response = await homeDispatcher.dispatch(claudeStart(createHomeTask().id, reviewer()))

      expect(response).toMatchObject({
        ok: true,
        result: { state: 'ready', account: { provider: 'claude', email: 'ops@netsat.co' } }
      })
      expect(attachParams[0]).toMatchObject({
        account: 'auto',
        excludedAccounts: ['ANA@koombea.com']
      })
      expect(workerRuntime.createManagedWorktree).toHaveBeenCalledWith(
        expect.objectContaining({ claudeAccountId: 'imac-ops' })
      )
    })

    it.each([
      [
        "only the author's account",
        {
          ...ANA_FREEST,
          claude: { accounts: [WORKER_ACCOUNTS.claude.accounts[0]], activeAccountId: null }
        }
      ],
      ['no managed account, so its global login may be the author', NO_ACCOUNTS]
    ])('refuses, starting nothing, on a host with %s', async (_label, roster) => {
      vi.mocked(workerRuntime.getAccountsSnapshot).mockReturnValue(roster as never)

      const response = await homeDispatcher.dispatch(claudeStart(createHomeTask().id, reviewer()))

      expect(response).toMatchObject({
        ok: true,
        result: { state: 'failed', refusal: { code: 'accounts_unusable' } }
      })
      expect(JSON.stringify(response)).toContain('ANA@koombea.com')
      expect(workerRuntime.createManagedWorktree).not.toHaveBeenCalled()
    })

    it("refuses the author's account named outright", async () => {
      const response = await homeDispatcher.dispatch(
        claudeStart(createHomeTask().id, reviewer('ana@koombea.com'))
      )

      expect(response).toMatchObject({
        ok: true,
        result: { state: 'failed', refusal: { code: 'invalid_argument' } }
      })
      expect(JSON.stringify(response)).toContain('must not run on')
      expect(workerRuntime.createManagedWorktree).not.toHaveBeenCalled()
    })

    it('refuses by name a host that would drop the exclusion', async () => {
      dropCapabilities(EXCLUDED_CAPABILITY)

      const response = await homeDispatcher.dispatch(claudeStart(createHomeTask().id, reviewer()))

      expect(response).toMatchObject({ ok: false, error: { code: 'capability_unsupported' } })
      expect(JSON.stringify(response)).toContain(EXCLUDED_CAPABILITY)
      expect(attachParams).toHaveLength(0)
    })

    it('refuses an exclusion with no selector for the host to apply it to', async () => {
      const response = await homeDispatcher.dispatch(
        claudeStart(createHomeTask().id, { remoteExcludedAccounts: ['ana@koombea.com'] })
      )

      expect(response).toMatchObject({ ok: false, error: { code: 'invalid_argument' } })
      expect(attachParams).toHaveLength(0)
    })
  })
})

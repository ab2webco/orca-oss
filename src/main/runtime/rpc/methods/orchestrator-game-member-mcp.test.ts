import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import {
  GAME_MEMBER_MCP_SERVERS_ACCOUNT_INPUTS_RUNTIME_CAPABILITY,
  GAME_MEMBER_MCP_SERVERS_ALLOWED_RUNTIME_CAPABILITY,
  GAME_MEMBER_MCP_SERVERS_RUNTIME_CAPABILITY
} from '../../../../shared/protocol-version'
import type { OrcaRuntimeService } from '../../orca-runtime'
import { RpcDispatcher } from '../dispatcher'
import { ORCHESTRATOR_GAME_MEMBER_MCP_METHODS } from './orchestrator-game-member-mcp'

type Calls = [string, string, unknown][]

function dispatcherWith(runtime: Record<string, unknown>) {
  const dispatcher = new RpcDispatcher({
    runtime: { getRuntimeId: () => 'runtime', ...runtime } as unknown as OrcaRuntimeService,
    methods: ORCHESTRATOR_GAME_MEMBER_MCP_METHODS
  })
  return async (params: unknown) =>
    await dispatcher.dispatch({
      id: 'm',
      authToken: 'test',
      method: 'game.memberMcpServers',
      params
    })
}

function pairedHost(capabilities: string[], answer: unknown = null) {
  const calls: Calls = []
  return {
    calls,
    runtime: {
      resolveOrchestrationWorkerServer: () => ({ environmentId: 'env_m1', name: 'm1' }),
      callOrchestrationWorkerServer: async (env: string, method: string, params: unknown) => {
        calls.push([env, method, params])
        return method === 'status.get' ? { capabilities } : answer
      }
    }
  }
}

const NOW = Date.now()

const limits = (usedPercent: number) => ({
  status: 'ok',
  session: { usedPercent, windowMinutes: 300, resetsAt: NOW + 3_600_000, resetDescription: null },
  weekly: null,
  updatedAt: NOW,
  error: null,
  source: 'api'
})

// Why ops is the freer one: auto alone picks it, so only the list can make it pick ana.
const HOST_ACCOUNTS = {
  claude: {
    accounts: [
      { id: 'm1-ana', email: 'ana@koombea.com', authMethod: 'subscription-oauth' },
      { id: 'm1-ops', email: 'ops@netsat.co', authMethod: 'subscription-oauth' }
    ],
    activeAccountId: 'm1-ops'
  },
  codex: { accounts: [], activeAccountId: null },
  rateLimits: {
    claude: limits(5),
    codex: null,
    inactiveClaudeAccounts: [{ accountId: 'm1-ana', rateLimits: limits(40) }],
    inactiveCodexAccounts: []
  }
}

describe('game.memberMcpServers', () => {
  let vault: string

  beforeEach(async () => {
    vault = await mkdtemp(join(tmpdir(), 'orca-member-mcp-rpc-'))
  })

  afterEach(async () => {
    await rm(vault, { recursive: true, force: true })
  })

  it("reads a pinned account's own vault, not this host's global login", async () => {
    await mkdir(vault, { recursive: true })
    await writeFile(
      join(vault, '.claude.json'),
      JSON.stringify({ mcpServers: { tambora: { command: 'uvx' } } })
    )
    const send = dispatcherWith({
      getClaudeManagedAuthPath: (id: string) => (id === 'acct_ana' ? vault : null)
    })

    await expect(send({ agent: 'claude', claudeAccountId: 'acct_ana' })).resolves.toMatchObject({
      ok: true,
      result: { checked: true, servers: ['tambora'], connectors: [] }
    })
    await expect(send({ agent: 'claude', claudeAccountId: 'acct_wsl' })).resolves.toMatchObject({
      ok: true,
      result: { checked: false }
    })
  })

  it('does not claim to know a Codex member or an SSH repo', async () => {
    const send = dispatcherWith({
      showRepo: async () => ({ displayName: 'cineco', path: '/srv/cineco', connectionId: 'ssh1' })
    })

    await expect(send({ agent: 'codex' })).resolves.toMatchObject({
      result: { checked: false, reason: "Orca cannot read a codex member's MCP servers yet" }
    })
    await expect(send({ agent: 'claude', repo: 'name:cineco' })).resolves.toMatchObject({
      result: { checked: false, reason: 'cineco runs its agents over SSH' }
    })
  })

  it('forwards to a paired host that can read its own, without --on', async () => {
    const answer = { checked: true, servers: [], connectors: [], account: 'bo@m1.example' }
    const host = pairedHost([GAME_MEMBER_MCP_SERVERS_RUNTIME_CAPABILITY], answer)
    const send = dispatcherWith(host.runtime)

    await expect(
      send({ on: 'm1', agent: 'claude', account: 'auto', repo: 'name:cineco' })
    ).resolves.toMatchObject({ ok: true, result: answer })
    expect(host.calls).toEqual([
      ['env_m1', 'status.get', undefined],
      ['env_m1', 'game.memberMcpServers', { agent: 'claude', account: 'auto', repo: 'name:cineco' }]
    ])
  })

  it('resolves auto from orchestrator.accounts, naming the account the start would pick', async () => {
    await writeFile(
      join(vault, '.claude.json'),
      JSON.stringify({ mcpServers: { tambora: { command: 'uvx' } } })
    )
    const send = dispatcherWith({
      getAccountsSnapshot: () => HOST_ACCOUNTS,
      refreshAccountsForMobile: async () => {},
      gameAgentsOnAccounts: async () => [],
      getClaudeManagedAuthPath: () => vault
    })

    await expect(send({ agent: 'claude', account: 'auto' })).resolves.toMatchObject({
      result: { checked: true, account: 'ops@netsat.co' }
    })
    await expect(
      send({ agent: 'claude', account: 'auto', allowedAccounts: ['ANA@koombea.com'] })
    ).resolves.toMatchObject({
      result: { checked: true, servers: ['tambora'], account: 'ana@koombea.com' }
    })
  })

  it('forwards the list to a paired host that limits its pick, and names one that cannot', async () => {
    const answer = { checked: true, servers: [], connectors: [], account: 'ana@koombea.com' }
    const listed = {
      on: 'm1',
      agent: 'claude',
      account: 'auto',
      allowedAccounts: ['ana@koombea.com']
    }
    const host = pairedHost(
      [
        GAME_MEMBER_MCP_SERVERS_RUNTIME_CAPABILITY,
        GAME_MEMBER_MCP_SERVERS_ALLOWED_RUNTIME_CAPABILITY
      ],
      answer
    )

    await expect(dispatcherWith(host.runtime)(listed)).resolves.toMatchObject({ result: answer })
    expect(host.calls[1]).toEqual([
      'env_m1',
      'game.memberMcpServers',
      { agent: 'claude', account: 'auto', allowedAccounts: ['ana@koombea.com'] }
    ])

    const older = pairedHost([GAME_MEMBER_MCP_SERVERS_RUNTIME_CAPABILITY], answer)
    await expect(dispatcherWith(older.runtime)(listed)).resolves.toMatchObject({
      result: {
        checked: false,
        reason:
          "m1 runs an Orca that cannot limit its account pick to this project's list; update Orca there"
      }
    })
    expect(older.calls.map(([, method]) => method)).toEqual(['status.get'])
  })

  describe("the start's other account inputs: a reviewer's exclusion and the home's readings (ORCA-1624)", () => {
    const hostWith = (snapshot: unknown) => ({
      getAccountsSnapshot: () => snapshot,
      refreshAccountsForMobile: async () => {},
      gameAgentsOnAccounts: async () => [],
      getClaudeManagedAuthPath: () => vault
    })
    // Why no reading on this host: only the home's can make its auto pick ana.
    const unread = {
      ...HOST_ACCOUNTS,
      rateLimits: { ...HOST_ACCOUNTS.rateLimits, claude: null, inactiveClaudeAccounts: [] }
    }
    const anaReading = {
      provider: 'claude',
      email: 'ana@koombea.com',
      session: { usedPercent: 10, resetsAt: null },
      weekly: null
    }
    const BOTH = [
      GAME_MEMBER_MCP_SERVERS_RUNTIME_CAPABILITY,
      GAME_MEMBER_MCP_SERVERS_ACCOUNT_INPUTS_RUNTIME_CAPABILITY
    ]

    it("keeps auto off the author's account, as the start does", async () => {
      const send = dispatcherWith(hostWith(HOST_ACCOUNTS))

      await expect(
        send({ agent: 'claude', account: 'auto', excludedAccounts: ['OPS@netsat.co'] })
      ).resolves.toMatchObject({ result: { checked: true, account: 'ana@koombea.com' } })
    })

    it("fills this host's unread accounts from the home's readings, as the start does", async () => {
      const send = dispatcherWith(hostWith(unread))

      await expect(send({ agent: 'claude', account: 'auto' })).resolves.toMatchObject({ ok: false })
      await expect(
        send({ agent: 'claude', account: 'auto', accountReadings: [anaReading] })
      ).resolves.toMatchObject({ result: { checked: true, account: 'ana@koombea.com' } })
    })

    it('forwards both to a paired host that honors them, and names one that would drop the exclusion', async () => {
      const answer = { checked: true, servers: [], connectors: [], account: 'ana@koombea.com' }
      const home = { getAccountsSnapshot: () => HOST_ACCOUNTS }
      const host = pairedHost(BOTH, answer)
      const excluded = { on: 'm1', agent: 'claude', account: 'auto', excludedAccounts: ['x@y.co'] }

      await expect(dispatcherWith({ ...home, ...host.runtime })(excluded)).resolves.toMatchObject({
        result: answer
      })
      expect(host.calls[1]?.[2]).toEqual({
        agent: 'claude',
        account: 'auto',
        excludedAccounts: ['x@y.co'],
        accountReadings: [
          expect.objectContaining({ provider: 'claude', email: 'ana@koombea.com' }),
          expect.objectContaining({ provider: 'claude', email: 'ops@netsat.co' })
        ]
      })

      const older = pairedHost([GAME_MEMBER_MCP_SERVERS_RUNTIME_CAPABILITY], answer)
      await expect(dispatcherWith({ ...home, ...older.runtime })(excluded)).resolves.toMatchObject({
        result: {
          checked: false,
          reason: 'm1 runs an Orca that cannot keep its account pick off x@y.co; update Orca there'
        }
      })
      expect(older.calls.map(([, method]) => method)).toEqual(['status.get'])
    })

    it('sends no readings for a named account, or to a host that would drop them', async () => {
      const home = { getAccountsSnapshot: () => HOST_ACCOUNTS }
      const host = pairedHost(BOTH)
      await dispatcherWith({ ...home, ...host.runtime })({
        on: 'm1',
        agent: 'claude',
        account: 'ana@koombea.com'
      })
      expect(host.calls[1]?.[2]).toEqual({ agent: 'claude', account: 'ana@koombea.com' })

      const older = pairedHost([GAME_MEMBER_MCP_SERVERS_RUNTIME_CAPABILITY])
      await dispatcherWith({ ...home, ...older.runtime })({
        on: 'm1',
        agent: 'claude',
        account: 'auto'
      })
      expect(older.calls[1]?.[2]).toEqual({ agent: 'claude', account: 'auto' })
    })
  })

  it('names an older paired host instead of asking it', async () => {
    const host = pairedHost([])
    const send = dispatcherWith(host.runtime)

    await expect(send({ on: 'm1', agent: 'claude' })).resolves.toMatchObject({
      result: {
        checked: false,
        reason: 'm1 runs an Orca that cannot list its MCP servers; update Orca there'
      }
    })
    expect(host.calls.map(([, method]) => method)).toEqual(['status.get'])
  })
})

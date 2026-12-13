import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ORCHESTRATOR_GAME_LAUNCH_HANDLERS } from './orchestrator-game-launch'
import { GAME_MCP_GRANT_REFUSED } from './orchestrator-game-launch-mcp'
import { RuntimeClientError, type RuntimeClient } from '../runtime-client'
import { IN_PROJECT_REPO_SCOPE } from './orchestrator-game-launch-test-fixtures'
import { GAME_MEMBER_MCP_GRANT_RUNTIME_CAPABILITY } from '../../shared/protocol-version'

const TODO_ITEM = {
  id: 'CIN-12',
  title: 'Cartelera page',
  url: '',
  status: 'To Do'
}

const STATE = {
  config: { mode: 'on' },
  agents: [],
  worktree: {
    id: 'repo1::/repo',
    path: '/repo',
    branch: 'main',
    displayName: 'cineco'
  },
  project: {
    reviews: null,
    todo: { provider: 'jira', total: 1, url: null, items: [TODO_ITEM] }
  },
  lead: {
    autostart: false,
    cap: 2,
    agent: 'claude',
    accounts: 'default',
    mcpServers: ['tambora']
  }
}

const INVENTORY = {
  checked: true,
  servers: ['plane', 'sonar', 'tambora'],
  connectors: ['claude.ai Gmail']
}

function fakeClient(
  mcp: unknown = INVENTORY,
  capabilities: string[] = [GAME_MEMBER_MCP_GRANT_RUNTIME_CAPABILITY]
) {
  const calls: [string, unknown][] = []
  const results: Record<string, unknown> = {
    'game.state': STATE,
    'game.memberRepoScope': IN_PROJECT_REPO_SCOPE,
    'game.memberMcpServers': mcp,
    'worktree.list': { worktrees: [] },
    'terminal.show': { terminal: { handle: 'h1' } },
    'status.get': { capabilities },
    'orchestration.runCurrent': { run: { id: 'run_1' } },
    'orchestration.taskCreate': { task: { id: 'task_1', status: 'ready' } },
    'orchestration.workerStart': {
      runId: 'run_1',
      taskId: 'task_1',
      dispatchId: 'dispatch_1',
      state: 'ready',
      effects: []
    }
  }
  const client = {
    call: async (method: string, params: unknown) => {
      calls.push([method, params])
      return { ok: true, result: results[method] }
    }
  } as unknown as RuntimeClient
  return { client, calls }
}

const launch = (client: RuntimeClient, extra: [string, string | boolean][]) =>
  ORCHESTRATOR_GAME_LAUNCH_HANDLERS['game launch']({
    flags: new Map<string, string | boolean>([['ticket', 'cin-12'], ...extra]),
    client,
    cwd: '/repo',
    json: false
  })

const startOf = (calls: [string, unknown][]) =>
  calls.find(([method]) => method === 'orchestration.workerStart')?.[1] as
    | Record<string, unknown>
    | undefined

const refusalOf = (promise: Promise<unknown>) => promise.catch((error: unknown) => error)

describe('orca game launch --mcp (ORCA-1669)', () => {
  const saved = { ...process.env }
  let printed: string[] = []
  let warnings: string[] = []

  beforeEach(() => {
    printed = []
    warnings = []
    vi.spyOn(console, 'log').mockImplementation((line: string) => {
      printed.push(line)
    })
    vi.spyOn(console, 'error').mockImplementation((line: string) => {
      warnings.push(line)
    })
    process.env.ORCA_WORKTREE_ID = 'repo1::/repo'
    process.env.ORCA_TERMINAL_HANDLE = 'h1'
  })

  afterEach(() => {
    vi.restoreAllMocks()
    process.env = { ...saved }
    process.exitCode = undefined
  })

  it('starts the member on only the named servers and lists the ones it left out', async () => {
    const { client, calls } = fakeClient()

    await launch(client, [['mcp', 'Plane, tambora']])

    expect(startOf(calls)?.mcpGrant).toEqual(['Plane', 'tambora'])
    expect(printed.join('\n')).toContain('MCP servers: Plane, tambora (left out: sonar).')
    expect(warnings).toEqual([])
  })

  it('starts the member on no server for --mcp none, and warns about the project list it drops', async () => {
    const { client, calls } = fakeClient()

    await launch(client, [['mcp', 'none']])

    expect(startOf(calls)?.mcpGrant).toEqual([])
    expect(printed.join('\n')).toContain('MCP servers: none (left out: plane, sonar, tambora).')
    expect(warnings).toEqual([
      'Warning: CIN-12: --mcp leaves out tambora from orchestrator.mcpServers; this member will not load it.'
    ])
  })

  it('sends no grant without --mcp, so the member loads every server as before', async () => {
    const { client, calls } = fakeClient()

    await launch(client, [])

    expect(startOf(calls)).not.toHaveProperty('mcpGrant')
  })

  it('saves the grant on the member record, and drops an earlier one when launched without --mcp', async () => {
    const recordedGrants = async (extra: [string, string][]) => {
      const { client, calls } = fakeClient()
      await launch(client, extra)
      return calls
        .filter(([method]) => method === 'game.memberRecord')
        .map(([, params]) => (params as { member: Record<string, unknown> }).member)
        .filter((member) => 'mcpGrant' in member)
        .map((member) => member.mcpGrant)
    }

    expect(await recordedGrants([['mcp', 'plane,tambora']])).toEqual([['plane', 'tambora']])
    expect(await recordedGrants([['mcp', 'none']])).toEqual([[]])
    expect(await recordedGrants([])).toEqual([null])
  })

  it('refuses, before any task exists, a name the account lacks or a claude.ai connector', async () => {
    const { client, calls } = fakeClient()

    const refusal = await refusalOf(launch(client, [['mcp', 'plane,Gmail']]))

    expect((refusal as RuntimeClientError).code).toBe(GAME_MCP_GRANT_REFUSED)
    expect((refusal as Error).message).toBe(
      'CIN-12: --mcp names Gmail, which this host · its default Claude login does not have (it has plane, sonar, tambora). claude.ai connectors (claude.ai Gmail) cannot be granted one by one. Name servers it has, or --mcp none.'
    )
    expect(calls.map(([method]) => method)).not.toContain('orchestration.taskCreate')
  })

  it.each([
    [
      'the host cannot read its servers',
      fakeClient({ checked: false, reason: 'cineco runs its agents over SSH' }),
      'CIN-12: --mcp cannot be applied (cineco runs its agents over SSH); launch without --mcp.'
    ],
    [
      'this Orca app cannot pass the grant on',
      fakeClient(INVENTORY, []),
      'CIN-12: --mcp needs a newer Orca app here; update or restart Orca; launch without --mcp.'
    ]
  ])('refuses rather than widen the grant when %s', async (_why, { client, calls }, message) => {
    const refusal = await refusalOf(launch(client, [['mcp', 'plane']]))

    expect(refusal).toBeInstanceOf(RuntimeClientError)
    expect((refusal as Error).message).toBe(message)
    expect(calls.map(([method]) => method)).not.toContain('orchestration.workerStart')
  })

  it('refuses a grant for an agent other than Claude', async () => {
    const { client } = fakeClient()

    const refusal = await refusalOf(
      launch(client, [
        ['mcp', 'plane'],
        ['agent', 'codex']
      ])
    )

    expect((refusal as Error).message).toBe(
      "CIN-12: --mcp narrows only a Claude member's servers, not a codex one's; launch without --mcp."
    )
  })

  it('refuses a list it cannot read', async () => {
    const { client } = fakeClient()

    const refusal = await refusalOf(launch(client, [['mcp', 'plane,,tambora']]))

    expect((refusal as Error).message).toBe(
      '--mcp must be none or up to 20 MCP server names separated by commas.'
    )
  })
})

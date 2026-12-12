import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ORCHESTRATOR_GAME_LAUNCH_HANDLERS } from './orchestrator-game-launch'
import { parseGameLead } from '../../shared/orchestrator-game-lead'
import { GAME_MCP_GRANT_REFUSED } from './orchestrator-game-launch-mcp'
import type { RuntimeClient, RuntimeClientError } from '../runtime-client'
import { IN_PROJECT_REPO_SCOPE } from './orchestrator-game-launch-test-fixtures'
import { GAME_MEMBER_MCP_GRANT_RUNTIME_CAPABILITY } from '../../shared/protocol-version'

const INVENTORY = { checked: true, servers: ['plane', 'sonar', 'tambora'], connectors: [] }

function fakeClient(args: { memberMcp?: unknown; title?: string; agent?: string }) {
  const calls: [string, unknown][] = []
  const state = {
    config: { mode: 'on' },
    agents: [],
    worktree: { id: 'repo1::/repo', path: '/repo', branch: 'main', displayName: 'cineco' },
    project: {
      reviews: null,
      todo: {
        provider: 'jira',
        total: 1,
        url: null,
        items: [{ id: 'CIN-12', title: args.title ?? 'Cartelera page', url: '', status: 'To Do' }]
      }
    },
    lead: {
      autostart: false,
      cap: 2,
      agent: args.agent ?? 'claude',
      accounts: 'default',
      ...(args.memberMcp ? { memberMcp: args.memberMcp } : {})
    }
  }
  const results: Record<string, unknown> = {
    'game.state': state,
    'game.memberRepoScope': IN_PROJECT_REPO_SCOPE,
    'game.memberMcpServers': INVENTORY,
    'worktree.list': { worktrees: [] },
    'terminal.show': { terminal: { handle: 'h1' } },
    'status.get': { capabilities: [GAME_MEMBER_MCP_GRANT_RUNTIME_CAPABILITY] },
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

const launch = (client: RuntimeClient, extra: [string, string][] = []) =>
  ORCHESTRATOR_GAME_LAUNCH_HANDLERS['game launch']({
    flags: new Map<string, string | boolean>([['ticket', 'cin-12'], ...extra]),
    client,
    cwd: '/repo',
    json: false
  })

const grantOf = (calls: [string, unknown][]) =>
  (calls.find(([method]) => method === 'orchestration.workerStart')?.[1] as Record<string, unknown>)
    ?.mcpGrant

describe('orca game launch with orca.yaml memberMcp (ORCA-1669)', () => {
  const saved = { ...process.env }

  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    vi.spyOn(console, 'error').mockImplementation(() => {})
    process.env.ORCA_WORKTREE_ID = 'repo1::/repo'
    process.env.ORCA_TERMINAL_HANDLE = 'h1'
  })

  afterEach(() => {
    vi.restoreAllMocks()
    process.env = { ...saved }
    process.exitCode = undefined
  })

  const memberMcp = { default: ['plane'], roles: { review: ['sonar'], audit: [] } }

  it('gives a member the default when its kind has no role', async () => {
    const { client, calls } = fakeClient({ memberMcp })

    await launch(client)

    expect(grantOf(calls)).toEqual(['plane'])
  })

  it("gives a member its ticket kind's role over the default, and none for an empty role", async () => {
    const review = fakeClient({ memberMcp, title: 'Review the cartelera page' })
    const audit = fakeClient({ memberMcp, title: 'Audit the cartelera page' })
    const flagged = fakeClient({ memberMcp })

    await launch(review.client)
    await launch(audit.client)
    await launch(flagged.client, [['kind', 'review']])

    expect(grantOf(review.calls)).toEqual(['sonar'])
    expect(grantOf(audit.calls)).toEqual([])
    expect(grantOf(flagged.calls)).toEqual(['sonar'])
  })

  it('lets an explicit --mcp win, and --mcp none mean none', async () => {
    const named = fakeClient({ memberMcp })
    const none = fakeClient({ memberMcp })

    await launch(named.client, [['mcp', 'tambora']])
    await launch(none.client, [['mcp', 'none']])

    expect(grantOf(named.calls)).toEqual(['tambora'])
    expect(grantOf(none.calls)).toEqual([])
  })

  it('sends no grant when the project sets none, as before', async () => {
    const { client, calls } = fakeClient({})

    await launch(client)

    expect(grantOf(calls)).toBeUndefined()
  })

  it('skips a Codex member instead of refusing the launch', async () => {
    const { client, calls } = fakeClient({ memberMcp, agent: 'codex' })

    await launch(client)

    expect(grantOf(calls)).toBeUndefined()
  })

  it.each([
    ['a misspelled key', { defualt: ['plane'] }, 'memberMcp.defualt is not a known setting'],
    [
      'an unknown role',
      { roles: { reviewer: ['plane'] } },
      'memberMcp.roles.reviewer is not a ticket kind'
    ],
    ['a wrong type', 'plane', 'memberMcp must be a mapping']
  ])('refuses the launch for %s, never launching on every server', async (_why, value, text) => {
    const parsed = parseGameLead({ memberMcp: value } as never).value?.memberMcp
    const { client, calls } = fakeClient({ memberMcp: parsed })

    const refusal = await launch(client).catch((error: unknown) => error)

    expect((refusal as RuntimeClientError).code).toBe(GAME_MCP_GRANT_REFUSED)
    expect((refusal as Error).message).toContain(`CIN-12: orchestratorGame.orchestrator.${text}`)
    expect((refusal as Error).message).toContain('fix it in orca.yaml')
    expect(calls.map(([method]) => method)).not.toContain('orchestration.taskCreate')
  })

  it('refuses a Codex launch too, but lets an explicit --mcp choose the servers', async () => {
    const memberMcp = parseGameLead({ memberMcp: { defualt: ['plane'] } } as never).value?.memberMcp
    const codex = fakeClient({ memberMcp, agent: 'codex' })
    const named = fakeClient({ memberMcp })

    const refusal = await launch(codex.client).catch((error: unknown) => error)
    await launch(named.client, [['mcp', 'plane']])

    expect((refusal as RuntimeClientError).code).toBe(GAME_MCP_GRANT_REFUSED)
    expect(grantOf(named.calls)).toEqual(['plane'])
  })

  it('refuses a name the account lacks, naming the orca.yaml key, never launching on every server', async () => {
    const { client, calls } = fakeClient({ memberMcp: { default: ['plane', 'jira'] } })

    const refusal = await launch(client).catch((error: unknown) => error)

    expect((refusal as RuntimeClientError).code).toBe(GAME_MCP_GRANT_REFUSED)
    expect((refusal as Error).message).toContain(
      'CIN-12: orchestratorGame.orchestrator.memberMcp names jira, which'
    )
    expect(calls.map(([method]) => method)).not.toContain('orchestration.taskCreate')
  })
})

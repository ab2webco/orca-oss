import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ORCHESTRATOR_GAME_LAUNCH_HANDLERS } from './orchestrator-game-launch'
import { RuntimeClientError, type RuntimeClient } from '../runtime-client'
import { IN_PROJECT_REPO_SCOPE } from './orchestrator-game-launch-test-fixtures'
import { GAME_MEMBER_PERMISSION_RUNTIME_CAPABILITY } from '../../shared/protocol-version'

const STATE = {
  config: { mode: 'on' },
  agents: [],
  worktree: { id: 'repo1::/repo', path: '/repo', branch: 'main', displayName: 'cineco' },
  project: {
    reviews: null,
    todo: {
      provider: 'jira',
      total: 1,
      url: null,
      items: [{ id: 'CIN-12', title: 'Cartelera page', url: '', status: 'To Do' }]
    }
  },
  lead: { autostart: false, cap: 2, agent: 'claude', accounts: 'default' }
}

function fakeClient(capabilities: string[] = [GAME_MEMBER_PERMISSION_RUNTIME_CAPABILITY]) {
  const calls: [string, unknown][] = []
  const results: Record<string, unknown> = {
    'game.state': STATE,
    'game.memberRepoScope': IN_PROJECT_REPO_SCOPE,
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

const launch = (client: RuntimeClient, ticket: string, extra: [string, string][] = []) =>
  ORCHESTRATOR_GAME_LAUNCH_HANDLERS['game launch']({
    flags: new Map<string, string | boolean>([['ticket', ticket], ...extra]),
    client,
    cwd: '/repo',
    json: false
  })

const startOf = (calls: [string, unknown][]) =>
  calls.find(([method]) => method === 'orchestration.workerStart')?.[1] as
    | Record<string, unknown>
    | undefined

const recordedPermissions = (calls: [string, unknown][]) =>
  calls
    .filter(([method]) => method === 'game.memberRecord')
    .map(([, params]) => (params as { member: Record<string, unknown> }).member)
    .filter((member) => 'permission' in member)
    .map((member) => member.permission)

const refusalOf = (promise: Promise<unknown>) => promise.catch((error: unknown) => error)

describe('orca game launch --permission (ORCA-1670)', () => {
  const saved = { ...process.env }
  let printed: string[] = []

  beforeEach(() => {
    printed = []
    vi.spyOn(console, 'log').mockImplementation((line: string) => {
      printed.push(line)
    })
    vi.spyOn(console, 'error').mockImplementation(() => undefined)
    process.env.ORCA_WORKTREE_ID = 'repo1::/repo'
    process.env.ORCA_TERMINAL_HANDLE = 'h1'
  })

  afterEach(() => {
    vi.restoreAllMocks()
    process.env = { ...saved }
    process.exitCode = undefined
  })

  it("starts a ticket's Claude reviewer unable to push or merge, saves it and says so", async () => {
    const { client, calls } = fakeClient()

    await launch(client, 'cin-12-review')

    expect(startOf(calls)?.memberPermission).toBe('no-push')
    expect(recordedPermissions(calls)).toEqual(['no-push'])
    expect(printed.join('\n')).toContain(
      'Permission: no-push (Claude denies git push and PR merge, enqueue, approve and comment).'
    )
  })

  it('starts any member with --permission no-push, and an author as before without it', async () => {
    const narrowed = fakeClient()
    await launch(narrowed.client, 'cin-12', [['permission', 'no-push']])
    const plain = fakeClient()
    await launch(plain.client, 'cin-12')

    expect(startOf(narrowed.calls)?.memberPermission).toBe('no-push')
    expect(startOf(plain.calls)).not.toHaveProperty('memberPermission')
    // Why null: a relaunch without the flag must drop the no-push an earlier launch saved.
    expect(recordedPermissions(plain.calls)).toEqual([null])
  })

  it('starts a reviewer as before with --permission default', async () => {
    const { client, calls } = fakeClient()

    await launch(client, 'cin-12-review', [['permission', 'default']])

    expect(startOf(calls)).not.toHaveProperty('memberPermission')
    expect(recordedPermissions(calls)).toEqual([null])
  })

  it('leaves a non-Claude reviewer as before, and refuses no-push asked for one', async () => {
    const reviewer = fakeClient()
    await launch(reviewer.client, 'cin-12-review', [['agent', 'codex']])
    const asked = fakeClient()
    const refusal = await refusalOf(
      launch(asked.client, 'cin-12', [
        ['agent', 'codex'],
        ['permission', 'no-push']
      ])
    )

    expect(startOf(reviewer.calls)).not.toHaveProperty('memberPermission')
    expect((refusal as Error).message).toBe(
      'CIN-12: --permission no-push denies tools only to a Claude member, not a codex one. Pass --permission default.'
    )
    expect(asked.calls.map(([method]) => method)).not.toContain('orchestration.taskCreate')
  })

  it('refuses, before any task exists, a reviewer this Orca app cannot deny pushing', async () => {
    const { client, calls } = fakeClient([])

    const refusal = await refusalOf(launch(client, 'cin-12-review'))

    expect(refusal).toBeInstanceOf(RuntimeClientError)
    expect((refusal as Error).message).toBe(
      'CIN-12-REVIEW is a reviewer, which launches with --permission no-push; that needs a newer Orca app here; update or restart Orca, or pass --permission default.'
    )
    expect(calls.map(([method]) => method)).not.toContain('orchestration.taskCreate')
  })

  it('refuses a value it does not know', async () => {
    const { client } = fakeClient()

    const refusal = await refusalOf(launch(client, 'cin-12', [['permission', 'read-only']]))

    expect((refusal as Error).message).toBe('--permission must be default or no-push.')
  })
})

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ORCHESTRATOR_GAME_RESUME_MEMBERS_HANDLERS } from './orchestrator-game-resume-members'
import type { RuntimeClient } from '../runtime-client'
import type { GameMemberResumeOutcome } from '../../shared/orchestrator-game-member-sessions'

const paused = (ticket: string, extra: Record<string, unknown> = {}) => ({
  ticket,
  name: `Merlin · ${ticket}`,
  agent: 'claude',
  account: 'ana@example.com',
  branch: ticket.toLowerCase(),
  lastState: 'working',
  resumable: true,
  runId: 'run_1',
  since: '2026-10-20T10:00:00.000Z',
  ...extra
})

const target = (ticket: string, extra: Record<string, unknown> = {}) => ({
  ticket,
  name: `Merlin · ${ticket}`,
  runId: 'run_1',
  taskId: `task_${ticket}`,
  worktreeId: `wt-${ticket}`,
  agent: 'claude',
  accountId: 'acct_ana',
  account: 'ana@example.com',
  ...extra
})

const LEAD = { paneKey: 'tab:lead', state: 'idle', isLeader: true, displayName: 'Lead' }

function fakeClient(args: {
  role?: 'lead' | 'member'
  pausedMembers?: unknown[]
  unlistedMembers?: unknown[]
  pausedMembersError?: string
  agents?: unknown[]
  cap?: number
  run?: { id: string } | null
  outcomes?: Record<string, GameMemberResumeOutcome>
  capabilities?: string[]
  start?: Record<string, unknown>
  workers?: unknown[]
}) {
  const calls: [string, Record<string, unknown>][] = []
  const client = {
    call: async (method: string, params: Record<string, unknown> = {}) => {
      calls.push([method, params])
      const results: Record<string, unknown> = {
        'game.state': {
          config: { mode: 'on' },
          agents: args.agents ?? [LEAD],
          lead: { autostart: false, cap: args.cap ?? 4, agent: 'claude' },
          ...(args.role ? { role: args.role } : {}),
          ...(args.pausedMembers ? { pausedMembers: args.pausedMembers } : {}),
          ...(args.unlistedMembers ? { unlistedMembers: args.unlistedMembers } : {}),
          ...(args.pausedMembersError ? { pausedMembersError: args.pausedMembersError } : {})
        },
        'terminal.show': { terminal: { handle: 'h1' } },
        'orchestration.runCurrent': { run: args.run === undefined ? { id: 'run_1' } : args.run },
        'orchestration.runUse': { run: { id: params.id } },
        'game.memberResume': args.outcomes?.[String(params.ticket)],
        'game.memberDiscard': {
          discarded: params.tickets === 'all' ? ['CIN-1', 'CIN-2'] : params.tickets,
          setAside: null
        },
        'status.get': { capabilities: args.capabilities ?? [] },
        'terminal.send': { send: { handle: params.terminal, accepted: true, bytesWritten: 1 } },
        'orchestration.workerList': { workers: args.workers ?? [] },
        'orchestration.workerStop': { state: 'stopped', processAction: 'closed_agent_terminal' },
        'terminal.close': { closed: true },
        'orchestration.taskCreate': { task: { id: `task_new_${String(params.taskTitle)}` } },
        'orchestration.workerStart': args.start ?? {
          runId: 'run_1',
          taskId: `task_${String(params.task).replace('task_', '')}`,
          dispatchId: `ctx_new_${String(params.task)}`,
          state: 'ready'
        }
      }
      return { ok: true, result: results[method] }
    }
  } as unknown as RuntimeClient
  return { client, calls }
}

const run = (client: RuntimeClient, flags: [string, string | boolean][] = [], json = true) =>
  ORCHESTRATOR_GAME_RESUME_MEMBERS_HANDLERS['game resume-members']({
    flags: new Map(flags),
    client,
    cwd: '/repo',
    json
  })

describe('orca game resume-members keeps a member on its MCP grant (ORCA-1669)', () => {
  const saved = { ...process.env }

  beforeEach(() => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    process.env.ORCA_WORKTREE_ID = 'wt1'
    process.env.ORCA_TERMINAL_HANDLE = 'h1'
    process.env.ORCA_PANE_KEY = 'tab:lead'
  })

  afterEach(() => {
    vi.restoreAllMocks()
    process.env = { ...saved }
    process.exitCode = undefined
  })

  it('starts a relaunch with the saved grant, an empty one included', async () => {
    for (const mcpGrant of [['plane'], []]) {
      const { client, calls } = fakeClient({
        pausedMembers: [paused('CIN-1', { resumable: false })],
        outcomes: { 'CIN-1': { outcome: 'relaunch', member: target('CIN-1', { mcpGrant }) } }
      })

      await run(client)

      expect(calls.find(([m]) => m === 'orchestration.workerStart')?.[1]).toMatchObject({
        agent: 'claude',
        mcpGrant
      })
    }
  })

  it('sends no grant for a member saved without one, nor for a reopened conversation', async () => {
    const plain = fakeClient({
      pausedMembers: [paused('CIN-1', { resumable: false })],
      outcomes: { 'CIN-1': { outcome: 'relaunch', member: target('CIN-1') } }
    })
    await run(plain.client)
    expect(plain.calls.find(([m]) => m === 'orchestration.workerStart')?.[1]).not.toHaveProperty(
      'mcpGrant'
    )

    // Why: the runtime reopened it with the grant already; worker-start refuses one on a terminal.
    const reopened = fakeClient({
      pausedMembers: [paused('CIN-2')],
      outcomes: {
        'CIN-2': {
          outcome: 'resumed',
          terminal: 'term_2',
          member: target('CIN-2', { mcpGrant: ['plane'] })
        }
      }
    })
    await run(reopened.client)
    expect(reopened.calls.find(([m]) => m === 'orchestration.workerStart')?.[1]).not.toHaveProperty(
      'mcpGrant'
    )
  })
})

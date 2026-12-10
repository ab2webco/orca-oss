import { beforeEach, describe, expect, it, vi } from 'vitest'

const callMock = vi.fn()

vi.mock('../runtime-client', () => {
  class RuntimeClient {
    readonly isRemote = false
    call = callMock
    getCliStatus = vi.fn()
    openOrca = vi.fn()
  }

  class RuntimeClientError extends Error {
    readonly code: string
    constructor(code: string, message: string) {
      super(message)
      this.code = code
    }
  }

  class RuntimeRpcFailureError extends RuntimeClientError {
    readonly response: unknown
    constructor(response: unknown) {
      super('runtime_error', 'runtime_error')
      this.response = response
    }
  }

  return { RuntimeClient, RuntimeClientError, RuntimeRpcFailureError }
})

import { main } from '../index'

const PROJECT = 'e665c0d5-22e7-495e-9ecf-3effee3ae370'
const ITEM = '38891d8b-2df0-4782-a3ad-7408d7aab472'
const STATES = [
  { id: 's-progress', name: 'In Progress', group: 'started' },
  { id: 's-done', name: 'Done', group: 'completed' },
  { id: 's-cancelled', name: 'Cancelled', group: 'cancelled' }
]

const workItem = {
  id: ITEM,
  identifier: 'ORCA-1667',
  sequenceId: 1667,
  title: 'Close gate',
  url: 'https://plane.example/browse/ORCA-1667/',
  project: { id: PROJECT, identifier: 'ORCA', name: 'Orca Lab' },
  state: STATES[0],
  labels: []
}

const liveMember = {
  paneKey: 'p1',
  displayName: 'ORCA-1667 Close gate',
  agentType: 'claude',
  state: 'working',
  toolName: null,
  isLeader: false,
  isMember: true,
  terminalHandle: 'term_1',
  review: {
    provider: 'github',
    number: 1811,
    title: 'feat: close gate (ORCA-1667)',
    url: 'https://github.com/o/r/pull/1811',
    state: 'open',
    ci: 'pending'
  }
}

/** Answers each runtime method from a table, so a test reads which calls were made. */
function runtime(results: Record<string, unknown>): void {
  callMock.mockImplementation(async (method: string) => {
    const result = results[method]
    if (typeof result === 'function') {
      return (result as () => never)()
    }
    if (result === undefined) {
      throw new Error(`unexpected call ${method}`)
    }
    return { id: 'r', ok: true, result, _meta: { runtimeId: 'runtime-1' } }
  })
}

const team = (agents: unknown[]) => ({
  config: { mode: 'on' },
  agents,
  worktree: null,
  review: null,
  workItem: null
})

const methods = (): string[] => callMock.mock.calls.map(([method]) => method as string)
const stderr = (): string =>
  vi
    .mocked(console.error)
    .mock.calls.map((call) => call.join(' '))
    .join('\n')

beforeEach(() => {
  vi.restoreAllMocks()
  callMock.mockReset()
  process.exitCode = undefined
  vi.spyOn(console, 'log').mockImplementation(() => {})
  vi.spyOn(console, 'error').mockImplementation(() => {})
})

describe('orca plane status set close gate (ORCA-1667)', () => {
  it('refuses Done while the ticket has a live member and an open PR, and writes nothing', async () => {
    runtime({
      'plane.getWorkItem': workItem,
      'plane.listStates': STATES,
      'game.state': team([liveMember]),
      'game.ownerQuestions': { questions: [], open: 0 }
    })

    await main(['plane', 'status', 'set', 'ORCA-1667', '--to', 'Done'], '/tmp/repo')

    expect(process.exitCode).toBe(1)
    expect(methods()).not.toContain('plane.updateWorkItem')
    expect(stderr()).toContain('Orca will not move ORCA-1667 to Done: it still has open work.')
    expect(stderr()).toContain('PR #1811 is open: https://github.com/o/r/pull/1811')
    expect(stderr()).toContain('member ORCA-1667 Close gate is working and has not finished')
  })

  it("refuses a member closing its own ticket, though a member's state lists no fleet", async () => {
    runtime({
      'plane.getWorkItem': workItem,
      'plane.listStates': STATES,
      // Why this shape: what `game.state` answered a live member pane on its paired host.
      'game.state': {
        ...team([{ ...liveMember, isLeader: true, isMember: undefined, review: undefined }]),
        role: 'member',
        worktree: {
          id: 'wt',
          path: '/w/orca-1667',
          branch: 'fabolivark/orca-1667',
          displayName: 'orca-1667'
        }
      },
      'game.ownerQuestions': () => {
        throw new Error('a member asks its lead')
      }
    })

    await main(['plane', 'status', 'set', 'ORCA-1667', '--to', 'Done'], '/tmp/repo')

    expect(process.exitCode).toBe(1)
    expect(methods()).not.toContain('plane.updateWorkItem')
    expect(stderr()).toContain("this session is ORCA-1667's member and is still running")
  })

  it('refuses Cancelled through save-issue --state the same way', async () => {
    runtime({
      'plane.getWorkItem': workItem,
      'plane.listStates': STATES,
      'game.state': team([liveMember]),
      'game.ownerQuestions': { questions: [], open: 0 }
    })

    await main(['plane', 'save-issue', 'ORCA-1667', '--state', 'Cancelled'], '/tmp/repo')

    expect(process.exitCode).toBe(1)
    expect(methods()).not.toContain('plane.updateWorkItem')
    expect(stderr()).toContain('Orca will not move ORCA-1667 to Cancelled')
  })

  it('moves to Done once nothing holds the ticket', async () => {
    runtime({
      'plane.getWorkItem': workItem,
      'plane.listStates': STATES,
      'game.state': team([]),
      'game.ownerQuestions': { questions: [], open: 0 },
      'plane.updateWorkItem': { ok: true }
    })

    await main(['plane', 'status', 'set', 'ORCA-1667', '--to', 'Done'], '/tmp/repo')

    expect(process.exitCode).toBeUndefined()
    expect(callMock).toHaveBeenCalledWith(
      'plane.updateWorkItem',
      {
        projectId: PROJECT,
        workItemId: ITEM,
        workspaceId: undefined,
        updates: { stateId: 's-done' }
      },
      { timeoutMs: 75_000 }
    )
  })

  it('closes past the gate with --force --reason and records the reason as a decision', async () => {
    runtime({
      'plane.getWorkItem': workItem,
      'plane.listStates': STATES,
      'game.state': team([liveMember]),
      'game.ownerQuestions': { questions: [], open: 0 },
      'game.decisionAdd': { decision: { id: 'd1' } },
      'plane.updateWorkItem': { ok: true }
    })

    await main(
      [
        'plane',
        'status',
        'set',
        'ORCA-1667',
        '--to',
        'Done',
        '--force',
        '--reason',
        'Superseded by ORCA-1700'
      ],
      '/tmp/repo'
    )

    expect(process.exitCode).toBeUndefined()
    expect(callMock).toHaveBeenCalledWith('game.decisionAdd', {
      worktreeId: process.env.ORCA_WORKTREE_ID,
      terminalHandle: process.env.ORCA_TERMINAL_HANDLE,
      ticket: 'ORCA-1667',
      decision: 'Moved ORCA-1667 to Done past the close gate',
      why: 'Superseded by ORCA-1700',
      evidence:
        'PR #1811 is open: https://github.com/o/r/pull/1811; member ORCA-1667 Close gate is working and has not finished'
    })
    expect(methods().indexOf('game.decisionAdd')).toBeLessThan(
      methods().indexOf('plane.updateWorkItem')
    )
  })

  it('refuses --force without a reason before any read', async () => {
    await main(['plane', 'status', 'set', 'ORCA-1667', '--to', 'Done', '--force'], '/tmp/repo')
    expect(process.exitCode).toBe(1)
    expect(methods()).not.toContain('plane.updateWorkItem')
    expect(stderr()).toContain('Pass --force and --reason "<why>" together')
  })

  it('never reads the team for a move that does not close the ticket', async () => {
    runtime({
      'plane.getWorkItem': workItem,
      'plane.listStates': STATES,
      'plane.updateWorkItem': { ok: true }
    })

    await main(['plane', 'status', 'set', 'ORCA-1667', '--to', 'In Progress'], '/tmp/repo')

    expect(process.exitCode).toBeUndefined()
    expect(methods()).toEqual(['plane.getWorkItem', 'plane.listStates', 'plane.updateWorkItem'])
  })

  it('moves and says the gate went unchecked when the team cannot be read', async () => {
    runtime({
      'plane.getWorkItem': workItem,
      'plane.listStates': STATES,
      'game.state': () => {
        throw new Error('runtime not running')
      },
      'plane.updateWorkItem': { ok: true }
    })

    await main(['plane', 'status', 'set', 'ORCA-1667', '--to', 'Done'], '/tmp/repo')

    expect(process.exitCode).toBeUndefined()
    expect(methods()).toContain('plane.updateWorkItem')
    expect(stderr()).toContain(
      'Close gate not checked for ORCA-1667: the team could not be read (runtime not running).'
    )
  })
})

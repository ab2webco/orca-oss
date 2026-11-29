import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { formatSweep, type GameSweepResult } from './orchestrator-game-fleet-format'
import {
  LEAD,
  fakeClient,
  freeing,
  member,
  merged,
  run,
  stateWith
} from './orchestrator-game-fleet-test-fixtures'

// Why: follow-ups share their member's remote terminal, so its handle names several dispatches and
// sweep released a newer, already released one while the row's own stayed (ORCA-1076).
describe('game sweep --close on a remote member', () => {
  const saved = { ...process.env }
  let output: string[] = []

  beforeEach(() => {
    output = []
    vi.spyOn(console, 'log').mockImplementation((line: string) => {
      output.push(line)
    })
    process.env.ORCA_WORKTREE_ID = 'wt1'
    process.env.ORCA_TERMINAL_HANDLE = 'term_lead'
    process.env.ORCA_PANE_KEY = 'tab:lead'
  })

  afterEach(() => {
    vi.restoreAllMocks()
    process.env = { ...saved }
    process.exitCode = undefined
  })

  it("releases the row's own dispatch, not the newest one on its terminal", async () => {
    const agents = [
      LEAD,
      member({
        paneKey: 'remote:ctx_e42bad601c21',
        displayName: 'Daisy · ORCA-1011',
        state: 'done',
        review: merged,
        terminalHandle: 'term_56b6b93e',
        remote: { host: 'm1', stateKnown: true, ticketDone: true }
      })
    ]
    const worker = (dispatchId: string) => ({
      dispatchId,
      agentTerminalHandle: 'term_56b6b93e',
      workerState: 'succeeded',
      terminalState: 'retained'
    })
    const { client, calls } = fakeClient(stateWith({ agents }), {
      'orchestration.workerList': {
        workers: [worker('ctx_e42bad601c21'), worker('ctx_f6ba698758d8')],
        counts: {}
      },
      'orchestration.workerRelease': {
        dispatchId: 'ctx_e42bad601c21',
        state: 'released',
        processAction: 'closed_agent_terminal',
        worktreeDispatches: [{ dispatchId: 'ctx_3566aba071f0', state: 'released' }]
      }
    })

    await run('game sweep', client, [['close', true]])

    expect(freeing(calls.slice(1))).toEqual([
      ['orchestration.workerList', {}],
      ['orchestration.workerRelease', { dispatch: 'ctx_e42bad601c21' }]
    ])
    expect(JSON.parse(output.join('')).result.finished[0].closed).toEqual({
      via: 'release',
      dispatchId: 'ctx_e42bad601c21',
      state: 'released',
      worktreeDispatches: [{ dispatchId: 'ctx_3566aba071f0', state: 'released' }]
    })
  })

  // Why (ORCA-1397): sweep freed a member whose Run completed with its PR open and recorded it merged.
  it('leaves a member whose home Run completed with its PR open: nothing released, nothing recorded', async () => {
    const agents = [
      LEAD,
      member({
        paneKey: 'remote:ctx_1397',
        displayName: 'ORCA-1397',
        state: 'done',
        review: { ...merged, state: 'open' },
        terminalHandle: 'term_1397',
        remote: { host: 'm1', stateKnown: true, ticketDone: true }
      })
    ]
    const { client, calls } = fakeClient(stateWith({ agents }))

    await run('game sweep', client, [['close', true]])

    expect(calls.map(([method]) => method)).not.toContain('game.historyRecord')
    expect(freeing(calls.slice(1))).toEqual([])
    expect(JSON.parse(output.join('')).result).toEqual({ closed: true, finished: [] })
  })

  it('sweeps an audit member whose Run completed with no PR and records it stopped, not merged', async () => {
    const agents = [
      LEAD,
      member({
        paneKey: 'remote:ctx_audit',
        displayName: 'ORCA-1383',
        state: 'done',
        terminalHandle: 'term_audit',
        launch: {
          model: 'Sonnet 5.5',
          effort: 'medium',
          chosenBy: { by: 'lead', kind: 'audit', source: 'flag' }
        },
        remote: { host: 'm1', stateKnown: true, ticketDone: true }
      })
    ]
    const { client, calls } = fakeClient(stateWith({ agents }), {
      'orchestration.workerList': {
        workers: [
          {
            dispatchId: 'ctx_audit',
            agentTerminalHandle: 'term_audit',
            workerState: 'succeeded',
            terminalState: 'retained'
          }
        ],
        counts: {}
      },
      'orchestration.workerRelease': {
        dispatchId: 'ctx_audit',
        state: 'released',
        processAction: 'closed_agent_terminal'
      }
    })

    await run('game sweep', client, [['close', true]])

    const recorded = calls.find(([method]) => method === 'game.historyRecord')?.[1] as {
      record: { outcome: string; pr: string | null }
    }
    expect(recorded.record).toEqual(expect.objectContaining({ outcome: 'stopped', pr: null }))
    expect(freeing(calls.slice(1))).toEqual([
      ['orchestration.workerList', {}],
      ['orchestration.workerRelease', { dispatch: 'ctx_audit' }]
    ])
  })

  // Why (ORCA-1483): with its pane closed on the host, sweep --close wrote its history and released nothing.
  it('releases a remote member with no terminal by its dispatch, then records it', async () => {
    const agents = [
      LEAD,
      member({
        paneKey: 'remote:ctx_1177',
        displayName: 'Daisy · ORCA-1177',
        state: 'done',
        review: merged,
        terminalHandle: undefined,
        remote: { host: 'koombea', stateKnown: true, ticketDone: true }
      })
    ]
    const { client, calls } = fakeClient(stateWith({ agents }), {
      'orchestration.workerList': {
        workers: [
          {
            dispatchId: 'ctx_1177',
            agentTerminalHandle: null,
            workerState: 'succeeded',
            terminalState: 'retained'
          }
        ],
        counts: {}
      },
      'orchestration.workerRelease': {
        dispatchId: 'ctx_1177',
        state: 'released',
        processAction: 'none'
      }
    })

    await run('game sweep', client, [['close', true]])

    expect(freeing(calls.slice(1))).toEqual([
      ['orchestration.workerList', {}],
      ['orchestration.workerRelease', { dispatch: 'ctx_1177' }]
    ])
    expect(calls.map(([method]) => method)).toContain('game.historyRecord')
    expect(JSON.parse(output.join('')).result.finished[0].closed).toEqual({
      via: 'release',
      dispatchId: 'ctx_1177',
      state: 'released'
    })
  })

  it('writes no history for a remote member with no terminal whose release was kept', async () => {
    const agents = [
      LEAD,
      member({
        paneKey: 'remote:ctx_1177',
        displayName: 'Daisy · ORCA-1177',
        state: 'done',
        review: merged,
        terminalHandle: undefined,
        remote: { host: 'koombea', stateKnown: true, ticketDone: true }
      })
    ]
    const { client, calls } = fakeClient(stateWith({ agents }), {
      'orchestration.workerList': { workers: [], counts: {} },
      'orchestration.workerRelease': {
        dispatchId: 'ctx_1177',
        state: 'retained',
        reason: 'not_settled'
      }
    })

    await run('game sweep', client, [['close', true]])

    expect(calls.map(([method]) => method)).not.toContain('game.historyRecord')
    expect(freeing(calls.slice(1))).toEqual([
      ['orchestration.workerList', {}],
      ['orchestration.workerRelease', { dispatch: 'ctx_1177' }]
    ])
  })

  it('names the other dispatches of its worktree that the release freed', () => {
    const entry = {
      row: { ticket: 'ORCA-1011', name: 'Daisy · ORCA-1011', host: 'm1' },
      reason: 'ticket done',
      pending: [],
      closed: {
        via: 'release' as const,
        dispatchId: 'ctx_e42bad601c21',
        state: 'released',
        worktreeDispatches: [{ dispatchId: 'ctx_3566aba071f0', state: 'released' }]
      }
    } as unknown as GameSweepResult['finished'][number]

    expect(formatSweep({ closed: true, finished: [entry] })).toContain(
      'release ctx_e42bad601c21 [released] with ctx_3566aba071f0 [released]'
    )
  })
})

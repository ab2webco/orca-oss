import { describe, expect, it } from 'vitest'
import type { OrcaRuntimeService } from '../../orca-runtime'
import { RpcDispatcher } from '../dispatcher'
import { ORCHESTRATOR_GAME_LEAD_RETIRE_METHODS } from './orchestrator-game-lead-retire'

function dispatcherWith(retirement: unknown) {
  const calls = { retire: [] as unknown[], unbind: [] as unknown[], changed: 0 }
  const runtime = {
    getRuntimeId: () => 'runtime',
    getGameLeads: () => ({
      retire: async (key: unknown) => {
        calls.retire.push(key)
        return retirement
      }
    }),
    getOrchestrationDb: () => ({
      unbindRetiredLeadRuns: (lead: unknown) => {
        calls.unbind.push(lead)
        return ['run_1']
      }
    }),
    noteGameFleetChanged: () => {
      calls.changed += 1
    }
  } as unknown as OrcaRuntimeService
  const dispatcher = new RpcDispatcher({ runtime, methods: ORCHESTRATOR_GAME_LEAD_RETIRE_METHODS })
  const send = (params: unknown) =>
    dispatcher.dispatch({ id: 'r', authToken: 'test', method: 'game.leadRetire', params })
  return { send, calls }
}

const RETIRED = {
  retired: true,
  project: 'orca-oss',
  label: 'Run home',
  handle: 'term_a',
  paneKey: 'tab_a:leaf'
}

describe('game.leadRetire RPC', () => {
  it("unbinds a retired lead's Runs and tells the fleet's readers", async () => {
    const { send, calls } = dispatcherWith(RETIRED)

    await expect(send({ lead: 'Run home' })).resolves.toMatchObject({
      result: { ...RETIRED, unboundRuns: ['run_1'] }
    })
    expect(calls.retire).toEqual([{ lead: 'Run home' }])
    expect(calls.unbind).toEqual([RETIRED])
    expect(calls.changed).toBe(1)
  })

  it('unbinds nothing when the lead still runs', async () => {
    const running = { retired: false, reason: 'running', handle: 'term_a' }
    const { send, calls } = dispatcherWith(running)

    await expect(send({ worktreeId: 'wt-1' })).resolves.toMatchObject({ result: running })
    expect(calls.unbind).toEqual([])
    expect(calls.changed).toBe(0)
  })

  it('refuses a call that names neither a lead nor a worktree', async () => {
    const { send, calls } = dispatcherWith(RETIRED)

    await expect(send({})).resolves.toMatchObject({ ok: false })
    expect(calls.retire).toEqual([])
  })
})

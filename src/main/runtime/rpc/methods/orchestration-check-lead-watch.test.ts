import { afterEach, describe, expect, it } from 'vitest'
import type { RpcContext } from '../core'
import { createOrchestrationRpcHarness } from './orchestration-rpc-test-harness'
import type { OrchestrationDb } from '../../orchestration/db'
import type { OrcaRuntimeService } from '../../orca-runtime'
import { GAME_LEAD_REPORT_TYPES } from '../../../../shared/orchestrator-game-lead-brief'
import { ORCHESTRATION_LEGACY_RUN_ID } from '../../../../shared/orchestration-rpc-contract'

describe("orchestration.check: the lead's typed watch (ORCA-861)", () => {
  const h = createOrchestrationRpcHarness()
  let db: OrchestrationDb
  let runtime: OrcaRuntimeService
  let ctx: RpcContext
  let activeRunId: string | undefined

  afterEach(() => {
    h.cleanup()
  })

  const watch = () =>
    h.call(
      'orchestration.check',
      {
        terminal: 'term_coord',
        wait: true,
        types: GAME_LEAD_REPORT_TYPES,
        timeoutMs: 300
      },
      ctx
    ) as Promise<{ messages: { id: string; type: string }[]; timedOut: boolean }>

  it("wakes on another lead's status reply", async () => {
    ;({ db, runtime, ctx, activeRunId } = h.setup(true))
    const otherLead = db.createRun({
      objective: 'CineCo',
      coordinatorHandle: 'term_other_lead',
      coordinatorPaneKey: 'tab_other:leaf_other'
    })
    const waiting = watch()
    const reply = db.insertMessage({
      from: 'term_other_lead',
      to: 'term_coord',
      subject: 'CineCo lead: failures',
      runId: otherLead.id
    })
    runtime.notifyMessageArrived('term_coord', 'status')

    const result = await waiting
    expect(result.timedOut).toBe(false)
    expect(result.messages.map((row) => row.id)).toEqual([reply.id])
  })

  it("stays asleep on a member's status ping", async () => {
    ;({ db, runtime, ctx, activeRunId } = h.setup(true))
    const task = db.createTask({ spec: 'member work', runId: activeRunId })
    db.createDispatchContext(task.id, 'term_worker')
    const waiting = watch()
    db.insertMessage({
      from: 'term_worker',
      to: `run:${activeRunId}`,
      subject: 'Still testing',
      runId: activeRunId
    })
    runtime.notifyMessageArrived(`run:${activeRunId}`, 'status')

    expect((await waiting).timedOut).toBe(true)
  })

  it("wakes on a member's finished PR and leaves its Dispatch open (ORCA-1544)", async () => {
    ;({ db, runtime, ctx, activeRunId } = h.setup(true))
    const task = db.createTask({ spec: 'eight planned PRs', runId: activeRunId })
    const dispatch = db.createDispatchContext(task.id, 'term_worker')
    const waiting = watch()
    await h.call(
      'orchestration.send',
      {
        from: 'term_worker',
        type: 'merge_ready',
        subject: 'PR #1558 ready',
        body: 'Part 1 of 8 at 0123abc',
        payload: JSON.stringify({ taskId: task.id, dispatchId: dispatch.id })
      },
      ctx
    )

    const result = await waiting
    expect(result.timedOut).toBe(false)
    expect(result.messages.map((row) => row.type)).toEqual(['merge_ready'])
    expect(db.getDispatchContextById(dispatch.id)?.status).toBe('dispatched')
    expect(db.getTask(task.id)?.status).not.toBe('completed')
  })
})

// Why: `game watch --lead` reads legacy mail through these three host answers (ORCA-1554).
describe('orchestration.check: legacy mail to a lead with no Run (ORCA-1554)', () => {
  const h = createOrchestrationRpcHarness()

  afterEach(() => {
    h.cleanup()
  })

  const check = (ctx: RpcContext, params: Record<string, unknown>) =>
    h.call(
      'orchestration.check',
      { terminal: 'term_coord', types: GAME_LEAD_REPORT_TYPES, ...params },
      ctx
    ) as Promise<{ messages: { id: string }[]; deliveryId?: string | null }>

  it('refuses the consuming wait, shows it to a peek, and delivers it once a Run binds', async () => {
    const { db, ctx } = h.setup(false)
    const legacy = db.insertMessage({
      from: 'term_person',
      to: 'term_coord',
      subject: 'Blocked: CI',
      type: 'escalation',
      runId: ORCHESTRATION_LEGACY_RUN_ID
    })

    await expect(check(ctx, { wait: true, timeoutMs: 300 })).rejects.toMatchObject({
      code: 'legacy_read_only'
    })
    expect((await check(ctx, { peek: true })).messages.map((row) => row.id)).toEqual([legacy.id])

    db.createRun({
      objective: 'Lead',
      coordinatorHandle: 'term_coord',
      coordinatorPaneKey: h.coordinatorPaneKey
    })
    const bound = await check(ctx, { wait: true, timeoutMs: 300 })
    expect(bound.deliveryId).toEqual(expect.any(String))
    expect(bound.messages.map((row) => row.id)).toEqual([legacy.id])
  })
})

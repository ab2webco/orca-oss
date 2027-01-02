import { afterEach, describe, expect, it } from 'vitest'
import { OrchestrationDb } from './db'
import { recordDispatchActivities } from './dispatch-activity-monitor'
import type { DispatchActivityObservation } from './dispatch-activity-observation'
import { reattachSilentFailures } from './dispatch-silence-reattach'

const PANE = 'tab_w:33333333-3333-4333-8333-333333333333'
const quiet = { notifyMessageArrived: () => {} }
const NOW = Date.parse('2027-01-01T20:00:00.000Z')
const minutesAgo = (minutes: number): number => NOW - minutes * 60_000
const iso = (ms: number): string => new Date(ms).toISOString()
const unseen: DispatchActivityObservation = { hook: null, lastOutputAt: null }

let db: OrchestrationDb | undefined

afterEach(() => {
  db?.close()
  db = undefined
})

const open = (): OrchestrationDb => (db ??= new OrchestrationDb(':memory:'))

function dispatchFor(handle: string): string {
  const task = open().createTask({ spec: `work for ${handle}` })
  return open().createDispatchContext(task.id, handle).id
}

const activityOf = (dispatchId: string): string | null =>
  open().getDispatchContextById(dispatchId)?.last_activity_at ?? null

function record(handle: string, observation: DispatchActivityObservation): void {
  recordDispatchActivities(
    open(),
    (asked) => (asked === handle ? observation : unseen),
    new Date(NOW)
  )
}

// Why: a hook over 30 minutes old is no longer fresh, and a redraw then read as the member's activity (ORCA-1839).
describe('activity of a member whose last hook left the fresh window', () => {
  it('keeps a settled hook as the last activity, whatever the terminal printed after it', () => {
    const idle = dispatchFor('term_idle')

    record('term_idle', {
      hook: null,
      lastHook: { status: 'idle', updatedAt: minutesAgo(22 * 60) },
      lastOutputAt: minutesAgo(19)
    })

    expect(activityOf(idle)).toBe(iso(minutesAgo(22 * 60)))
  })

  it('still counts terminal output for a member whose stale hook says working', () => {
    const working = dispatchFor('term_working')

    record('term_working', {
      hook: null,
      lastHook: { status: 'working', updatedAt: minutesAgo(40) },
      lastOutputAt: minutesAgo(2)
    })

    expect(activityOf(working)).toBe(iso(minutesAgo(2)))
    expect(
      open()
        .getStaleDispatches(iso(minutesAgo(10)))
        .map((ctx) => ctx.id)
    ).not.toContain(working)
  })

  it('still counts terminal output for an agent that never reported a hook', () => {
    const noHooks = dispatchFor('term_nohooks')

    record('term_nohooks', { hook: null, lastHook: null, lastOutputAt: minutesAgo(3) })

    expect(activityOf(noHooks)).toBe(iso(minutesAgo(3)))
  })
})

describe('a member failed for silence whose last hook left the fresh window', () => {
  function failedBySilence(handle: string): string {
    const task = open().createTask({ spec: `work for ${handle}` })
    const dispatch = open().createDispatchContext(task.id, handle, PANE)
    open().mintDispatchCapability({
      dispatchId: dispatch.id,
      paneKey: PANE,
      processIncarnation: 'inc'
    })
    open().armDispatchLifecycleDeadline(dispatch.id, 0)
    expect(
      open().expireDispatchLifecycleDeadline({
        dispatchId: dispatch.id,
        nowIso: new Date(Date.now() + 60_000).toISOString(),
        reason: 'no lifecycle signal',
        subject: 'Dispatch failed: no lifecycle signal'
      }).expired
    ).toBe(true)
    return dispatch.id
  }

  const reattach = (observation: DispatchActivityObservation) =>
    reattachSilentFailures(open(), () => observation, quiet, new Date(Date.now() + 10_000))

  it('reattaches it while its stale working hook still prints, as before', () => {
    const dispatchId = failedBySilence('term_printing')

    expect(
      reattach({
        hook: null,
        lastHook: { status: 'working', updatedAt: Date.now() - 40 * 60_000 },
        lastOutputAt: Date.now() + 5_000
      })
    ).toEqual([{ dispatchId, action: 'reattached' }])
  })

  it('keeps it failed when only a redraw followed its settled hook', () => {
    failedBySilence('term_redrawn')

    expect(
      reattach({
        hook: null,
        lastHook: { status: 'idle', updatedAt: Date.now() - 40 * 60_000 },
        lastOutputAt: Date.now() + 5_000
      })
    ).toEqual([])
  })
})

// Why: after an Orca restart the restored hook was skipped, a redraw was recorded, and the column only moved forward (ORCA-1839).
describe('a wrong later activity recorded before the settled hook was seen', () => {
  it('heals to the settled hook time', () => {
    const member = dispatchFor('term_restart')
    record('term_restart', { hook: null, lastHook: null, lastOutputAt: minutesAgo(5) })
    expect(activityOf(member)).toBe(iso(minutesAgo(5)))

    record('term_restart', {
      hook: null,
      lastHook: { status: 'done', updatedAt: minutesAgo(3 * 60) },
      lastOutputAt: minutesAgo(1)
    })

    expect(activityOf(member)).toBe(iso(minutesAgo(3 * 60)))
  })

  it('never moves back for output or a working hook', () => {
    const member = dispatchFor('term_busy')
    record('term_busy', { hook: null, lastHook: null, lastOutputAt: minutesAgo(5) })

    record('term_busy', { hook: null, lastHook: null, lastOutputAt: minutesAgo(9) })
    record('term_busy', {
      hook: null,
      lastHook: { status: 'working', updatedAt: minutesAgo(50) },
      lastOutputAt: minutesAgo(8)
    })

    expect(activityOf(member)).toBe(iso(minutesAgo(5)))
  })
})

import { describe, expect, it } from 'vitest'
import { RuntimeClientError, type RuntimeClient } from '../runtime-client'
import { watchLeadReports, type LeadReportDeps } from './orchestrator-game-lead-reports'

const END = new RuntimeClientError('test_end', 'test ended')
const GONE = new RuntimeClientError('runtime_unavailable', 'Orca closed')
const STOPPED =
  'alert watch stopped: the report wait failed: test ended. Start it again: orca game watch --lead'

const report = (id: string, deliveryId: string) => ({
  deliveryId,
  messages: [{ id, from_handle: 'term_m1', type: 'worker_done', subject: 'done', body: 'short' }],
  count: 1,
  timedOut: false
})
const quiet = { deliveryId: null, messages: [], count: 0, timedOut: true }

type Step = { result: unknown } | { error: unknown }

/** A host whose `orchestration.check` answers `steps` in order, then ends the watch. */
function fakeHost(steps: Step[]) {
  const events: string[] = []
  const checks: Record<string, unknown>[] = []
  const client = {
    call: async (method: string, params: Record<string, unknown>) => {
      expect(method).toBe('orchestration.check')
      checks.push(params)
      events.push(`check ack=${String(params.ack)}`)
      const step = steps.shift() ?? { error: END }
      if ('error' in step) {
        throw step.error
      }
      return { ok: true, result: step.result }
    }
  } as unknown as RuntimeClient
  return { client, events, checks }
}

function fakeDeps(events: string[]) {
  const lines: string[] = []
  const slept: number[] = []
  const deps: LeadReportDeps = {
    now: () => 0,
    sleep: async (ms) => {
      slept.push(ms)
    },
    print: (line) => {
      lines.push(line)
      events.push('print')
    },
    flush: async () => {
      events.push('flush')
    }
  }
  return { lines, slept, deps }
}

const lead = { terminal: 'term_lead', paneKey: 'tab:leaf', cli: 'orca' }

describe('game watch --lead carries the report wait (ORCA-1338)', () => {
  it('prints each delivery as one report line and acks it with the next wait, only after flushing it', async () => {
    const host = fakeHost([
      { result: report('msg_1', 'dlv_1') },
      { result: quiet },
      { result: report('msg_2', 'dlv_2') }
    ])
    const { lines, deps } = fakeDeps(host.events)

    await expect(watchLeadReports(host.client, lead, deps)).rejects.toBe(END)

    const reports = lines.filter((line) => line.startsWith('report '))
    expect(reports.map((line) => JSON.parse(line.slice('report '.length)).deliveryId)).toEqual([
      'dlv_1',
      'dlv_2'
    ])
    expect(host.events).toEqual([
      'check ack=undefined',
      'print',
      'flush',
      'check ack=dlv_1',
      // Why: a quiet wait has nothing to ack and prints nothing.
      'check ack=undefined',
      'print',
      'flush',
      'check ack=dlv_2',
      'print'
    ])
    expect(lines.at(-1)).toBe(STOPPED)
    expect(host.checks[0]).toMatchObject({
      terminal: 'term_lead',
      terminalPaneKey: 'tab:leaf',
      types: 'worker_done,merge_ready,escalation,question,decision_gate',
      wait: true,
      timeoutMs: 900_000,
      compatibilityCliCommand: 'orca'
    })
  })

  it('keeps an unsent ack through a lost runtime and sends it when Orca is back', async () => {
    const host = fakeHost([
      { result: report('msg_1', 'dlv_1') },
      { error: GONE },
      { error: GONE },
      { result: quiet }
    ])
    const { lines, slept, deps } = fakeDeps(host.events)

    await expect(watchLeadReports(host.client, lead, deps)).rejects.toBe(END)

    expect(host.checks.map((check) => check.ack)).toEqual([
      undefined,
      'dlv_1',
      'dlv_1',
      'dlv_1',
      undefined
    ])
    expect(slept).toEqual([2_000, 5_000])
    // Why: the fleet loop says when Orca is lost; two lines for one loss would only cost the lead a turn.
    expect(lines.filter((line) => line.startsWith('alert'))).toEqual([STOPPED])
  })

  it('waits behind another report wait, says so once, and takes over when it ends', async () => {
    const held = new RuntimeClientError(
      'waiter_exists',
      'Run run_1 already has an active actionable waiter.'
    )
    const host = fakeHost([{ error: held }, { error: held }, { result: report('msg_1', 'dlv_1') }])
    const { lines, slept, deps } = fakeDeps(host.events)

    await expect(watchLeadReports(host.client, lead, deps)).rejects.toBe(END)

    expect(slept).toEqual([30_000, 30_000])
    expect(lines.filter((line) => line.includes('another report wait'))).toHaveLength(1)
    expect(lines.some((line) => line.startsWith('report '))).toBe(true)
  })

  it('drops an ack the host no longer holds instead of stopping', async () => {
    const stale = new RuntimeClientError(
      'stale_delivery',
      'Delivery dlv_1 does not belong to this Run.'
    )
    const host = fakeHost([
      { result: report('msg_1', 'dlv_1') },
      { error: stale },
      { result: quiet }
    ])
    const { deps } = fakeDeps(host.events)

    await expect(watchLeadReports(host.client, lead, deps)).rejects.toBe(END)

    expect(host.checks.map((check) => check.ack)).toEqual([
      undefined,
      'dlv_1',
      undefined,
      undefined
    ])
  })

  it('names the lead CLI in its reads but never sends the host a path it would refuse', async () => {
    const long = { ...report('msg_1', 'dlv_1') }
    long.messages[0].body = 'x'.repeat(2_000)
    const host = fakeHost([{ result: long }])
    const { lines, deps } = fakeDeps(host.events)
    const cli = '/Applications/Orca Lab.app/orca'

    await expect(watchLeadReports(host.client, { ...lead, cli }, deps)).rejects.toBe(END)

    expect(host.checks[0].compatibilityCliCommand).toBeUndefined()
    const printed = JSON.parse(lines[0].slice('report '.length)) as { readInFull: string[] }
    expect(printed.readInFull[0]).toContain("'/Applications/Orca Lab.app/orca'")
    expect(Object.keys(printed)[0]).toBe('readInFull')
  })

  it('without an Orca terminal says once that reports are not in the watch, and never ends it', async () => {
    const host = fakeHost([])
    const { lines, deps } = fakeDeps(host.events)

    const outcome = await Promise.race([
      watchLeadReports(host.client, { ...lead, terminal: undefined }, deps).then(
        () => 'ended',
        () => 'ended'
      ),
      new Promise((resolve) => setTimeout(() => resolve('still running'), 20))
    ])

    expect(outcome).toBe('still running')
    expect(host.checks).toEqual([])
    expect(lines).toEqual([
      "alert reports are not in this watch: this shell has no Orca terminal handle, so it cannot wait for them. Run it in the lead's pane; alerts keep coming."
    ])
  })
})

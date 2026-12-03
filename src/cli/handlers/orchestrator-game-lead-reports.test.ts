import { describe, expect, it } from 'vitest'
import { RuntimeClientError, type RuntimeClient } from '../runtime-client'
import { watchLeadReports, type LeadReportDeps } from './orchestrator-game-lead-reports'
import { GAME_LEAD_REPORT_TYPES } from '../../shared/orchestrator-game-lead-brief'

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

describe('game watch --lead: legacy mail to a lead with no Run (ORCA-1554)', () => {
  // The host facts this relies on are pinned in orchestration-check-lead-watch.test.ts.
  const legacyRefused = new RuntimeClientError(
    'legacy_read_only',
    'Legacy orchestration messages are inspect-only; use --peek or --all. No acknowledgment was applied.'
  )
  const message = (id: string, type = 'escalation') => ({
    id,
    run_id: 'run_legacy_local',
    from_handle: 'term_person',
    type,
    subject: id
  })
  const peeked = (...ids: string[]) => ({
    messages: ids.map((id) => message(id)),
    count: ids.length
  })

  it('shows the legacy message, keeps waiting, and delivers the later report once a Run binds', async () => {
    const later = { ...message('msg_later', 'worker_done'), run_id: 'run_1' }
    const host = fakeHost([
      { error: legacyRefused },
      { result: peeked('msg_legacy_1') },
      { error: legacyRefused },
      { result: peeked('msg_legacy_1', 'msg_legacy_2') },
      // Why both legacy messages again: a Run that binds delivers the lead's unread handle mail.
      {
        result: {
          deliveryId: 'dlv_1',
          messages: [message('msg_legacy_1'), message('msg_legacy_2'), later],
          count: 3
        }
      }
    ])
    const { lines, slept, deps } = fakeDeps(host.events)

    await expect(watchLeadReports(host.client, lead, deps)).rejects.toBe(END)

    const reports = lines
      .filter((line) => line.startsWith('report '))
      .map((line) => JSON.parse(line.slice('report '.length)) as { messages: { id: string }[] })
    expect(reports.map((report) => report.messages.map((row) => row.id))).toEqual([
      ['msg_legacy_1'],
      ['msg_legacy_2'],
      ['msg_later']
    ])
    const alerts = lines.filter((line) => line.startsWith('alert'))
    expect(alerts).toHaveLength(2)
    expect(alerts[0]).toMatch(/^alert legacy mail reached the lead before a Run bound this pane/)
    expect(alerts[1]).toBe(STOPPED)
    expect(slept).toEqual([30_000, 30_000])
    expect(host.checks.filter((check) => check.peek === true)).toEqual([
      {
        terminal: 'term_lead',
        terminalPaneKey: 'tab:leaf',
        types: GAME_LEAD_REPORT_TYPES,
        peek: true
      },
      {
        terminal: 'term_lead',
        terminalPaneKey: 'tab:leaf',
        types: GAME_LEAD_REPORT_TYPES,
        peek: true
      }
    ])
    expect(host.checks.at(-1)).toMatchObject({ ack: 'dlv_1', wait: true })
  })

  it('acks a delivery that holds only messages it already showed, without a line', async () => {
    const host = fakeHost([
      { error: legacyRefused },
      { result: peeked('msg_legacy_1') },
      { result: { deliveryId: 'dlv_1', messages: [message('msg_legacy_1')], count: 1 } },
      { result: { deliveryId: 'dlv_2', messages: [message('msg_legacy_1')], count: 1 } }
    ])
    const { lines, deps } = fakeDeps(host.events)

    await expect(watchLeadReports(host.client, lead, deps)).rejects.toBe(END)

    // Why the last one prints: once delivered, the message is no longer one only peeked at.
    expect(lines.filter((line) => line.startsWith('report '))).toHaveLength(2)
    expect(host.checks.map((check) => check.ack)).toEqual([
      undefined,
      undefined,
      undefined,
      'dlv_1',
      'dlv_2'
    ])
  })
})

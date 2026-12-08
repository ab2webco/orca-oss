import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RuntimeClientError, type RuntimeClient } from '../runtime-client'
import { watchAsLead } from './orchestrator-game-watch'
import { LEAD_WATCH_GIVE_UP_MS, type LeadWatchDeps } from './orchestrator-game-lead-watch'

const GONE = new RuntimeClientError('runtime_unavailable', 'Orca closed')
const END = new RuntimeClientError('test_end', 'test ended')
const STOPPED = 'alert watch stopped: test ended. Start it again: orca game watch --lead'

const member = (ticket: string) => ({
  paneKey: `p-${ticket}`,
  displayName: `${ticket} work`,
  agentType: 'claude',
  state: 'idle',
  toolName: null,
  isLeader: false,
  isMember: true,
  terminalHandle: `term_${ticket}`
})
const idleAlert = (ticket: string) => `alert ${ticket} idle with no PR (no branch read): push`
const stateOf = (...tickets: string[]) => ({ agents: tickets.map(member), lead: { cap: 4 } })

type Step = { fleet: { version: number; changed: boolean }; afterMs?: number } | { error: unknown }
const fleet = (version: number, changed = false, afterMs = 0): Step => ({
  fleet: { version, changed },
  afterMs
})

/**
 * One Orca host: `game.fleetWait` follows `steps` and ends the watch after them, each state read
 * takes the next of `states` (the last one repeats), and the cursor lives in `cursors` unless the
 * host is older than it.
 */
function fakeHost(opts: {
  steps: Step[]
  states: unknown[]
  cursors?: Map<string, string[]>
  isOld?: boolean
  clock?: { now: number }
}) {
  const calls: [string, unknown][] = []
  const states = [...opts.states]
  const client = {
    call: async (method: string, params: { key?: string; alerts?: string[] }) => {
      calls.push([method, params])
      if (method === 'game.leadWatchCursor' || method === 'game.leadWatchAck') {
        if (opts.isOld || !opts.cursors) {
          throw new RuntimeClientError('method_not_found', `Unknown method ${method}`)
        }
        if (method === 'game.leadWatchAck') {
          opts.cursors.set(params.key!, [...params.alerts!])
          return { ok: true, result: { acked: true } }
        }
        const alerts = opts.cursors.get(params.key!)
        return { ok: true, result: { cursor: alerts ? { alerts, at: 'x' } : null } }
      }
      if (method === 'game.state') {
        return { ok: true, result: states.length > 1 ? states.shift() : states[0] }
      }
      const step = opts.steps.shift() ?? { error: END }
      if ('error' in step) {
        throw step.error
      }
      if (opts.clock && step.afterMs) {
        opts.clock.now += step.afterMs
      }
      return { ok: true, result: step.fleet }
    }
  } as unknown as RuntimeClient
  return { client, calls }
}

/** A clock that only moves when the watch sleeps, and the lines it printed. */
function fakeDeps() {
  const clock = { now: Date.parse('2026-12-02T10:00:00Z') }
  const lines: string[] = []
  const deps: LeadWatchDeps = {
    now: () => clock.now,
    sleep: async (ms) => {
      clock.now += ms
    },
    print: (line) => {
      lines.push(line)
    }
  }
  return { clock, lines, deps }
}

const noAutoReview = async (): Promise<string[]> => []

beforeEach(() => {
  vi.stubEnv('ORCA_PANE_KEY', 'pane-lead')
  vi.stubEnv('ORCA_TERMINAL_HANDLE', 'term_lead')
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('game watch --lead through a lost runtime (ORCA-1338)', () => {
  it('reconnects instead of ending, says so once each way, and counts versions afresh', async () => {
    const { client, calls } = fakeHost({
      steps: [fleet(5), ...Array.from({ length: 6 }, () => ({ error: GONE })), fleet(1)],
      states: [stateOf('CIN-1')],
      cursors: new Map()
    })
    const { lines, deps } = fakeDeps()

    await expect(watchAsLead(client, noAutoReview, deps)).rejects.toBe(END)

    expect(lines).toEqual([
      'ready 5',
      idleAlert('CIN-1'),
      "alert watch lost Orca's runtime (runtime_unavailable): it keeps reconnecting, and says so when it is back.",
      'alert watch reconnected to Orca after 92 s: alerts resume.',
      STOPPED
    ])
    const waits = calls.filter(([method]) => method === 'game.fleetWait').map(([, p]) => p)
    expect(waits.at(-2)).toEqual({})
  })

  it('says nothing for a blip shorter than 20 s', async () => {
    const { client } = fakeHost({
      steps: [fleet(1), { error: GONE }, fleet(1)],
      states: [stateOf('CIN-1')],
      cursors: new Map()
    })
    const { lines, deps } = fakeDeps()

    await expect(watchAsLead(client, noAutoReview, deps)).rejects.toBe(END)

    expect(lines.filter((line) => line.startsWith('alert watch'))).toEqual([STOPPED])
  })

  it('gives up after 30 min without an answer, and says how to start it again', async () => {
    const { client } = fakeHost({
      steps: Array.from({ length: 200 }, () => ({ error: GONE })),
      states: [],
      cursors: new Map()
    })
    const { clock, lines, deps } = fakeDeps()
    const start = clock.now

    await expect(watchAsLead(client, noAutoReview, deps)).rejects.toBe(GONE)

    expect(clock.now - start).toBeGreaterThanOrEqual(LEAD_WATCH_GIVE_UP_MS)
    expect(lines.at(-1)).toBe(
      "alert watch stopped: Orca's runtime has not answered for 30 min (runtime_unavailable). Start it again: orca game watch --lead"
    )
  })
})

describe('game watch --lead keeps what it told the lead on its host (ORCA-1338)', () => {
  it('works as before on a host without the cursor, which cannot remember across a restart', async () => {
    const first = fakeHost({
      steps: [fleet(1), fleet(2, true)],
      states: [stateOf('CIN-1')],
      isOld: true
    })
    const again = fakeHost({ steps: [fleet(1)], states: [stateOf('CIN-1')], isOld: true })
    const one = fakeDeps()
    const two = fakeDeps()

    await expect(watchAsLead(first.client, noAutoReview, one.deps)).rejects.toBe(END)
    await expect(watchAsLead(again.client, noAutoReview, two.deps)).rejects.toBe(END)

    expect(one.lines).toEqual(['ready 1', idleAlert('CIN-1'), STOPPED])
    expect(two.lines).toEqual(['ready 1', idleAlert('CIN-1'), STOPPED])
  })

  it('a restarted watch of the same lead pane repeats nothing; a fresh lead in another pane starts its own', async () => {
    const cursors = new Map<string, string[]>()
    const run = async (pane: string) => {
      vi.stubEnv('ORCA_PANE_KEY', pane)
      const { client } = fakeHost({ steps: [fleet(1)], states: [stateOf('CIN-1')], cursors })
      const { lines, deps } = fakeDeps()
      await expect(watchAsLead(client, noAutoReview, deps)).rejects.toBe(END)
      return lines
    }

    expect(await run('pane-lead')).toEqual(['ready 1', idleAlert('CIN-1'), STOPPED])
    expect(await run('pane-lead')).toEqual(['ready 1', STOPPED])
    expect(await run('pane-fresh-lead')).toEqual(['ready 1', idleAlert('CIN-1'), STOPPED])
    expect(cursors.get('pane-lead')).toEqual(['idle-no-pr:CIN-1'])
  })

  it('an Orca restart under a running watch repeats no old alert and loses none raised while it was down', async () => {
    const cursors = new Map<string, string[]>()
    const { client } = fakeHost({
      steps: [
        fleet(40),
        ...Array.from({ length: 4 }, () => ({ error: GONE })),
        // Restarted: its first reads miss CIN-1, whose pane has not reconnected, then see it again.
        fleet(1),
        fleet(2, true),
        fleet(3, true)
      ],
      states: [stateOf('CIN-1'), stateOf('CIN-2'), stateOf('CIN-2'), stateOf('CIN-1', 'CIN-2')],
      cursors
    })
    const { lines, deps } = fakeDeps()

    await expect(watchAsLead(client, noAutoReview, deps)).rejects.toBe(END)

    expect(lines.filter((line) => !line.startsWith('alert watch'))).toEqual([
      'ready 40',
      idleAlert('CIN-1'),
      idleAlert('CIN-2')
    ])
    expect(cursors.get('pane-lead')?.toSorted()).toEqual(['idle-no-pr:CIN-1', 'idle-no-pr:CIN-2'])
  })

  it('prints an alert again when it clears and comes back once Orca has settled', async () => {
    const { clock, lines, deps } = fakeDeps()
    const { client } = fakeHost({
      // Why 3 min: the clear is read after a just-connected watch stops waiting for Orca to settle.
      steps: [fleet(1), fleet(2, true, 3 * 60_000), fleet(3, true)],
      states: [stateOf('CIN-1'), stateOf(), stateOf('CIN-1')],
      cursors: new Map(),
      clock
    })

    await expect(watchAsLead(client, noAutoReview, deps)).rejects.toBe(END)

    expect(lines.filter((line) => line === idleAlert('CIN-1'))).toHaveLength(2)
  })

  // Why: the stop times ride in the cursor so a restart keeps the grace; past it they must leave (ORCA-1623).
  it("keeps a stopped member's time in the cursor only for its release grace", async () => {
    const cursors = new Map<string, string[]>()
    const { clock, deps } = fakeDeps()
    const start = clock.now
    const { client, calls } = fakeHost({
      steps: [fleet(1), fleet(2, true), fleet(3, true, 2 * 60_000)],
      states: [stateOf('CIN-1'), stateOf(), stateOf()],
      cursors,
      clock
    })

    await expect(watchAsLead(client, noAutoReview, deps)).rejects.toBe(END)

    const stopsOf = (alerts: readonly string[]) => alerts.filter((one) => one.includes('stopped'))
    const acked = calls.flatMap(([method, params]) =>
      method === 'game.leadWatchAck' ? [stopsOf((params as { alerts: string[] }).alerts)] : []
    )
    expect(acked).toContainEqual([`\0stopped\0CIN-1\0${start}`])
    expect(stopsOf(cursors.get('pane-lead') ?? [])).toEqual([])
  })
})

describe('game watch --lead sweeps (ORCA-1338)', () => {
  it('names each member game sweep would free, once', async () => {
    const merged = {
      ...member('CIN-3'),
      state: 'done',
      review: {
        provider: 'github',
        number: 9,
        title: 'x',
        url: 'https://github.com/o/r/pull/9',
        state: 'merged'
      }
    }
    const { client } = fakeHost({
      steps: [fleet(1), fleet(2, true)],
      states: [{ agents: [merged], lead: { cap: 4 } }],
      cursors: new Map()
    })
    const { lines, deps } = fakeDeps()

    await expect(watchAsLead(client, noAutoReview, deps)).rejects.toBe(END)

    const sweep = lines.filter((line) => line.includes('game sweep --close'))
    expect(sweep).toHaveLength(1)
    expect(sweep[0]).toMatch(/^alert CIN-3 .*: free it with orca game sweep --close\.$/)
  })
})

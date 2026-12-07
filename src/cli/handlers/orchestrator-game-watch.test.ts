import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ORCHESTRATOR_GAME_WATCH_HANDLERS } from './orchestrator-game-watch'
import { RuntimeClientError, type RuntimeClient } from '../runtime-client'

const GONE = new RuntimeClientError('runtime_unavailable', 'Orca closed')
// Why not GONE: the lead's watch reconnects through a lost runtime, so its tests end on another failure.
const END = new RuntimeClientError('test_end', 'test ended')
const STOPPED = 'alert watch stopped: test ended. Start it again: orca game watch --lead'

/** The lead's own mailbox and cursor calls: no mail, no cursor, so its tests read the fleet alone. */
function leadSideCall(method: string): Promise<unknown> | null {
  if (method === 'orchestration.check') {
    return new Promise(() => {})
  }
  if (method === 'game.leadWatchCursor') {
    return Promise.resolve({ ok: true, result: { cursor: null } })
  }
  if (method === 'game.leadWatchAck') {
    return Promise.resolve({ ok: true, result: { acked: true } })
  }
  return null
}

// Why every test: a --lead watch that ends exits the process, and here it must not end the test worker (ORCA-1554).
let exited: number[] = []
beforeEach(() => {
  exited = []
  vi.spyOn(process, 'exit').mockImplementation(((code?: number) => {
    exited.push(code ?? 0)
  }) as never)
})

const stubLeadPane = () => {
  vi.stubEnv('ORCA_TERMINAL_HANDLE', 'term_lead')
  vi.stubEnv('ORCA_PANE_KEY', 'pane-lead')
}

/** Answers each `game.fleetWait` with the next reply, then fails as a closed Orca does. */
function fakeClient(replies: { version: number; changed: boolean }[]) {
  const calls: [string, unknown, unknown][] = []
  const client = {
    call: async (method: string, params: unknown, options: unknown) => {
      calls.push([method, params, options])
      const reply = replies.shift()
      if (!reply) {
        throw GONE
      }
      return { ok: true, result: reply }
    }
  } as unknown as RuntimeClient
  return { client, calls }
}

const run = (client: RuntimeClient) =>
  ORCHESTRATOR_GAME_WATCH_HANDLERS['game watch']({
    flags: new Map(),
    client,
    cwd: '/repo',
    json: false
  })

describe('orca game watch', () => {
  let output: string[] = []

  beforeEach(() => {
    output = []
    vi.spyOn(console, 'log').mockImplementation((line: string) => {
      output.push(line)
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('prints one line per fleet change, and none for a quiet wait', async () => {
    const { client, calls } = fakeClient([
      { version: 3, changed: false },
      { version: 4, changed: true },
      { version: 4, changed: false },
      { version: 6, changed: true }
    ])

    await expect(run(client)).rejects.toBe(GONE)

    expect(output).toEqual(['ready 3', 'fleet 4', 'fleet 6'])
    expect(calls.map(([method, params]) => [method, params])).toEqual([
      ['game.fleetWait', {}],
      ['game.fleetWait', { since: 3, timeoutMs: 25_000 }],
      ['game.fleetWait', { since: 4, timeoutMs: 25_000 }],
      ['game.fleetWait', { since: 4, timeoutMs: 25_000 }],
      ['game.fleetWait', { since: 6, timeoutMs: 25_000 }]
    ])
  })

  it('gives the socket longer than the host holds the wait', async () => {
    const { client, calls } = fakeClient([
      { version: 0, changed: false },
      { version: 0, changed: false }
    ])

    await expect(run(client)).rejects.toBe(GONE)

    expect(calls[1]?.[2]).toEqual({ timeoutMs: 35_000 })
  })

  // Why: ORCA-1214: the lead's fleet and merge-queue watch lived in a script outside Orca.
  describe('--lead', () => {
    const idleNoPr = {
      paneKey: 'p',
      displayName: 'CIN-1 Cartelera',
      agentType: 'claude',
      state: 'idle',
      toolName: null,
      isLeader: false,
      isMember: true,
      terminalHandle: 'term_1'
    }

    function leadClient(waits: { version: number; changed: boolean; afterMs?: number }[]) {
      const calls: string[] = []
      const client = {
        call: async (method: string) => {
          const side = leadSideCall(method)
          if (side) {
            return side
          }
          calls.push(method)
          if (method === 'game.state') {
            return { ok: true, result: { agents: [idleNoPr], lead: { cap: 4 } } }
          }
          const reply = waits.shift()
          if (!reply) {
            throw END
          }
          if (reply.afterMs) {
            vi.setSystemTime(Date.now() + reply.afterMs)
          }
          return { ok: true, result: { version: reply.version, changed: reply.changed } }
        }
      } as unknown as RuntimeClient
      return { client, calls }
    }

    const runLead = (client: RuntimeClient) =>
      ORCHESTRATOR_GAME_WATCH_HANDLERS['game watch']({
        flags: new Map([['lead', true]]),
        client,
        cwd: '/repo',
        json: false
      })

    beforeEach(stubLeadPane)
    afterEach(() => {
      vi.unstubAllEnvs()
    })

    it('prints each alert once and no fleet ticks, which would wake the lead for nothing', async () => {
      const { client } = leadClient([
        { version: 1, changed: false },
        { version: 2, changed: true },
        { version: 3, changed: true }
      ])

      await expect(runLead(client)).rejects.toBe(END)

      expect(output).toEqual([
        'ready 1',
        'alert CIN-1 idle with no PR (no branch read): push',
        STOPPED
      ])
    })

    it('reads the state on each fleet change, and on a quiet fleet once a minute at most', async () => {
      vi.useFakeTimers({ now: Date.parse('2026-11-14T20:00:00Z'), toFake: ['Date'] })
      const { client, calls } = leadClient([
        { version: 1, changed: false },
        { version: 1, changed: false, afterMs: 30_000 },
        { version: 1, changed: false, afterMs: 31_000 },
        { version: 2, changed: true }
      ])
      await expect(runLead(client)).rejects.toBe(END)
      vi.useRealTimers()

      expect(calls).toEqual([
        'game.fleetWait',
        'game.state',
        'game.fleetWait',
        'game.fleetWait',
        'game.state',
        'game.fleetWait',
        'game.state',
        'game.fleetWait'
      ])
    })
  })
})

describe('orca game watch --lead: an entry that leaves the merge queue (ORCA-1273)', () => {
  let output: string[] = []

  beforeEach(() => {
    output = []
    vi.spyOn(console, 'log').mockImplementation((line: string) => {
      output.push(line)
    })
  })

  afterEach(() => {
    vi.restoreAllMocks()
  })

  const queued = {
    id: '#42',
    title: 'PR 42',
    url: 'https://github.com/o/r/pull/42',
    position: 1,
    state: 'checks',
    since: null
  }
  // Why open: the member's cached review still said open when the queue merged it (#1304).
  const stateWith = (entries: unknown[]) => ({
    agents: [
      {
        paneKey: 'p',
        displayName: 'CIN-2 work',
        agentType: 'claude',
        state: 'working',
        toolName: null,
        isLeader: false,
        isMember: true,
        review: {
          provider: 'github',
          number: 42,
          title: 'x',
          url: queued.url,
          state: 'open',
          ci: 'success'
        }
      }
    ],
    lead: { cap: 4 },
    project: { reviews: null, todo: null, queue: { provider: 'github', entries } }
  })

  it("asks the host why the PR left and words the alert from GitHub's answer", async () => {
    const states = [stateWith([queued]), stateWith([])]
    const waits = [
      { version: 1, changed: false },
      { version: 2, changed: true }
    ]
    const asked: unknown[] = []
    stubLeadPane()
    const client = {
      call: async (method: string, params: unknown) => {
        const side = leadSideCall(method)
        if (side) {
          return side
        }
        if (method === 'game.state') {
          return { ok: true, result: states.shift() }
        }
        if (method === 'game.queueDeparture') {
          asked.push(params)
          return {
            ok: true,
            result: { state: 'merged', reason: 'merged', actor: 'github-merge-queue' }
          }
        }
        const reply = waits.shift()
        if (!reply) {
          throw END
        }
        return { ok: true, result: reply }
      }
    } as unknown as RuntimeClient

    await expect(
      ORCHESTRATOR_GAME_WATCH_HANDLERS['game watch']({
        flags: new Map([['lead', true]]),
        client,
        cwd: '/repo',
        json: false
      })
    ).rejects.toBe(END)
    vi.unstubAllEnvs()

    expect(asked).toEqual([expect.objectContaining({ number: 42 })])
    expect(output).toContain(
      'alert #42 merged from the queue: close its ticket and clean up its member.'
    )
  })
})

describe('orca game watch --lead: reports in the same watch (ORCA-1338)', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
  })

  it("prints the lead's report beside its alerts, and ends the watch when the report wait stops", async () => {
    const output: string[] = []
    vi.spyOn(console, 'log').mockImplementation((line: string) => {
      output.push(line)
    })
    stubLeadPane()
    const checks: Record<string, unknown>[] = []
    const client = {
      call: async (method: string, params: Record<string, unknown>) => {
        if (method === 'orchestration.check') {
          checks.push(params)
          if (checks.length > 1) {
            throw END
          }
          const done = { id: 'msg_1', from_handle: 'term_1', type: 'worker_done', subject: 'done' }
          return { ok: true, result: { deliveryId: 'dlv_1', messages: [done], count: 1 } }
        }
        const side = leadSideCall(method)
        if (side) {
          return side
        }
        // Why never: the fleet stays quiet, so only the report wait can end this watch.
        return new Promise(() => {})
      }
    } as unknown as RuntimeClient

    await expect(
      ORCHESTRATOR_GAME_WATCH_HANDLERS['game watch']({
        flags: new Map([['lead', true]]),
        client,
        cwd: '/repo',
        json: false
      })
    ).rejects.toBe(END)

    expect(checks[0]).toMatchObject({
      terminal: 'term_lead',
      terminalPaneKey: 'pane-lead',
      wait: true
    })
    expect(checks[1]).toMatchObject({ ack: 'dlv_1' })
    expect(output[0]).toBe(
      'report worker_done from term_1 no envelope "done" read in full: orca orchestration inbox --id msg_1'
    )
    expect(output.at(-1)).toBe(
      'alert watch stopped: the report wait failed: test ended. Start it again: orca game watch --lead'
    )
  })

  it('exits non-zero when the report wait stops, though the fleet loop is still polling (ORCA-1554)', async () => {
    vi.spyOn(console, 'log').mockImplementation(() => {})
    stubLeadPane()
    let fleetWaits = 0
    const client = {
      call: async (method: string) => {
        if (method === 'orchestration.check') {
          throw END
        }
        if (method === 'game.fleetWait') {
          fleetWaits += 1
        }
        const side = leadSideCall(method)
        // Why never: the fleet loop stays alive, as its pending wait keeps a real process alive.
        return side ?? new Promise(() => {})
      }
    } as unknown as RuntimeClient

    await expect(
      ORCHESTRATOR_GAME_WATCH_HANDLERS['game watch']({
        flags: new Map([['lead', true]]),
        client,
        cwd: '/repo',
        json: false
      })
    ).rejects.toBe(END)

    expect(fleetWaits).toBe(1)
    expect(exited).toEqual([1])
  })
})

describe('orca game watch --lead outside a pane (ORCA-1338)', () => {
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
  })

  it('keeps printing fleet alerts when there is no terminal handle to wait for reports on', async () => {
    const output: string[] = []
    vi.spyOn(console, 'log').mockImplementation((line: string) => {
      output.push(line)
    })
    vi.stubEnv('ORCA_TERMINAL_HANDLE', '')
    vi.stubEnv('ORCA_PANE_KEY', 'pane-lead')
    const member = {
      paneKey: 'p',
      displayName: 'CIN-1 Cartelera',
      agentType: 'claude',
      state: 'idle',
      toolName: null,
      isLeader: false,
      isMember: true,
      terminalHandle: 'term_1'
    }
    const waits = [{ version: 1, changed: false }]
    const checks: unknown[] = []
    const client = {
      call: async (method: string, params: unknown) => {
        if (method === 'orchestration.check') {
          checks.push(params)
        }
        const side = leadSideCall(method)
        if (side) {
          return side
        }
        if (method === 'game.state') {
          return { ok: true, result: { agents: [member], lead: { cap: 4 } } }
        }
        const reply = waits.shift()
        if (!reply) {
          throw END
        }
        return { ok: true, result: reply }
      }
    } as unknown as RuntimeClient

    await expect(
      ORCHESTRATOR_GAME_WATCH_HANDLERS['game watch']({
        flags: new Map([['lead', true]]),
        client,
        cwd: '/repo',
        json: false
      })
    ).rejects.toBe(END)

    expect(checks).toEqual([])
    expect(output[0]).toMatch(/^alert reports are not in this watch/)
    expect(output).toContain('alert CIN-1 idle with no PR (no branch read): push')
    expect(output.at(-1)).toBe(STOPPED)
  })
})

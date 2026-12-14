import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ORCHESTRATOR_GAME_WATCH_HANDLERS } from './orchestrator-game-watch'
import { RuntimeClientError, type RuntimeClient } from '../runtime-client'

/** ORCA-1740: alerts the 2026-12-13/14 leads got for what they had already handled. */

const END = new RuntimeClientError('test_end', 'test ended')
const MIN = 60_000

type Read = { state: Record<string, unknown>; atMin?: number }
type Departure = Record<string, unknown> | null

const member = (ticket: string, more: Record<string, unknown> = {}) => ({
  paneKey: `p-${ticket}`,
  displayName: `${ticket} work`,
  agentType: 'claude',
  state: 'working',
  toolName: null,
  isLeader: false,
  isMember: true,
  terminalHandle: `term_${ticket}`,
  ...more
})

const pr = (number: number, more: Record<string, unknown> = {}) => ({
  provider: 'github',
  number,
  title: `PR ${number}`,
  url: `https://github.com/o/r/pull/${number}`,
  state: 'open',
  ci: 'success',
  headSha: 'sha-a',
  ...more
})

const queued = (number: number, more: Record<string, unknown> = {}) => ({
  id: `#${number}`,
  title: `PR ${number}`,
  url: `https://github.com/o/r/pull/${number}`,
  position: 1,
  state: 'checks',
  since: START,
  ...more
})

const START = Date.parse('2026-12-14T10:00:00Z')

const project = (entries: unknown[] | null = []) => ({
  reviews: null,
  todo: null,
  queue: { provider: 'github', entries }
})

/** One Orca host: its `game.state` reads, its cursor store and the departures GitHub answers. */
function fakeHost(departures: Record<number, Departure> = {}) {
  const store = new Map<string, string[]>()
  let reads: Read[] = []
  let read = 0
  let waits = 0
  const client = {
    call: async (method: string, params: { key?: string; alerts?: string[]; number?: number }) => {
      if (method === 'orchestration.check') {
        return new Promise(() => {})
      }
      if (method === 'game.leadWatchCursor') {
        const alerts = store.get(params.key!)
        return {
          ok: true,
          result: { cursor: alerts ? { alerts, at: 'x' } : null }
        }
      }
      if (method === 'game.leadWatchAck') {
        store.set(params.key!, [...params.alerts!])
        return { ok: true, result: { acked: true } }
      }
      if (method === 'game.queueDeparture') {
        return { ok: true, result: departures[params.number!] ?? null }
      }
      if (method === 'game.state') {
        const one = reads[Math.min(read, reads.length - 1)]
        read += 1
        return { ok: true, result: { lead: { cap: 6 }, ...one.state } }
      }
      if (waits >= reads.length) {
        throw END
      }
      waits += 1
      vi.setSystemTime(START + (reads[waits - 1]?.atMin ?? waits - 1) * MIN)
      return { ok: true, result: { version: waits, changed: true } }
    }
  } as unknown as RuntimeClient

  /** Runs one `game watch --lead` over `next` and returns its alert lines. */
  const watch = async (next: Read[]): Promise<string[]> => {
    reads = next
    read = 0
    waits = 0
    const output: string[] = []
    const log = vi.spyOn(console, 'log').mockImplementation((line: string) => {
      output.push(line)
    })
    await expect(
      ORCHESTRATOR_GAME_WATCH_HANDLERS['game watch']({
        flags: new Map([['lead', true]]),
        client,
        cwd: '/repo',
        json: false
      })
    ).rejects.toBe(END)
    log.mockRestore()
    return output.filter((line) => line.startsWith('alert ') && !line.startsWith('alert watch'))
  }

  /** `orca game settle` from the lead's pane, against the state `now` shows. */
  const settle = async (
    subject: string,
    reason: string | null,
    now: Record<string, unknown>,
    more: [string, string | boolean][] = []
  ) => {
    reads = [{ state: now }]
    read = 0
    const output: string[] = []
    const log = vi.spyOn(console, 'log').mockImplementation((line: string) => {
      output.push(line)
    })
    // Why loaded here: on code without the command, the watch tests above still run and fail alone.
    const { ORCHESTRATOR_GAME_SETTLE_HANDLERS } = await import('./orchestrator-game-settle.js')
    try {
      await ORCHESTRATOR_GAME_SETTLE_HANDLERS['game settle']({
        flags: new Map<string, string | boolean>([
          ['subject', subject],
          ...(reason === null ? [] : [['reason', reason] as [string, string]]),
          ...more
        ]),
        client,
        cwd: '/repo',
        json: false
      })
    } finally {
      log.mockRestore()
    }
    return output
  }

  return { watch, settle, store }
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] })
  vi.setSystemTime(START)
  vi.stubEnv('ORCA_TERMINAL_HANDLE', 'term_lead')
  vi.stubEnv('ORCA_PANE_KEY', 'pane-lead')
  vi.spyOn(process, 'exit').mockImplementation((() => {}) as never)
})

afterEach(() => {
  vi.useRealTimers()
  vi.restoreAllMocks()
  vi.unstubAllEnvs()
})

describe('orca game watch --lead: unchanged state is no news (ORCA-1740)', () => {
  it('says CI red once for one head, though the red reads clear and return between', async () => {
    const red = (ci: string) => ({
      agents: [
        member('ORCA-1652', {
          review: pr(1905, { ci, mergeState: 'blocked' })
        })
      ],
      project: project()
    })
    const host = fakeHost()

    // Why minutes apart: the watch's first 3 min after a connect already keep a cleared alert told.
    const alerts = await host.watch([
      { state: red('failure'), atMin: 0 },
      { state: red('pending'), atMin: 5 },
      { state: red('failure'), atMin: 10 }
    ])

    expect(alerts).toEqual([
      'alert ORCA-1652 CI red on #1905 open, merge state blocked: give it its next step now.'
    ])
  })

  it('says CI red again for a new head that is red too', async () => {
    const red = (headSha: string) => ({
      agents: [
        member('ORCA-1652', {
          review: pr(1905, { ci: 'failure', mergeState: 'blocked', headSha })
        })
      ],
      project: project()
    })
    const host = fakeHost()

    const alerts = await host.watch([{ state: red('sha-a') }, { state: red('sha-b') }])

    expect(alerts).toHaveLength(2)
  })

  it('keeps a told CI red told across a watch restart while its head holds', async () => {
    const red = (ci: string) => ({
      agents: [
        member('ORCA-1652', {
          review: pr(1905, { ci, mergeState: 'blocked' })
        })
      ],
      project: project()
    })
    const host = fakeHost()

    const first = await host.watch([
      { state: red('failure'), atMin: 0 },
      { state: red('pending'), atMin: 5 }
    ])
    // Why past the settle window: a restarted watch then trusts its reads again.
    const second = await host.watch([
      { state: red('pending'), atMin: 10 },
      { state: red('pending'), atMin: 15 },
      { state: red('failure'), atMin: 20 }
    ])

    expect(first).toHaveLength(1)
    expect(second).toEqual([])
  })

  it('says ready to merge once for one head, though its verdict flaps', async () => {
    const ready = (verdict: string) => ({
      agents: [
        member('ORCA-1734', {
          review: pr(1907, {
            ready: { verdict, why: 'PR #1907 is ready to merge' }
          })
        })
      ],
      project: project()
    })
    const host = fakeHost()

    const alerts = await host.watch([
      { state: ready('ready'), atMin: 0 },
      { state: ready('blocked'), atMin: 5 },
      { state: ready('ready'), atMin: 10 }
    ])

    expect(alerts).toEqual(['alert ORCA-1734 PR #1907 is ready to merge: queue it.'])
  })
})

describe("orca game watch --lead: the lead's own actions (ORCA-1740)", () => {
  it('stays quiet for a dequeue by the gh login the watch reads as its own', async () => {
    const host = fakeHost({
      1908: {
        state: 'open',
        reason: 'manual',
        actor: 'fabolivark',
        viewer: 'fabolivark'
      }
    })

    const alerts = await host.watch([
      { state: { agents: [], project: project([queued(1908)]) } },
      { state: { agents: [], project: project([]) } }
    ])

    expect(alerts).toEqual([])
  })

  it('still names a dequeue by someone else', async () => {
    const host = fakeHost({
      1908: {
        state: 'open',
        reason: 'manual',
        actor: 'someone',
        viewer: 'fabolivark'
      }
    })

    const alerts = await host.watch([
      { state: { agents: [], project: project([queued(1908)]) } },
      { state: { agents: [], project: project([]) } }
    ])

    expect(alerts).toEqual([
      'alert #1908 dequeued by someone: queue it again only when that is settled.'
    ])
  })

  it('says a merge once, though the queue read lists the merged PR again and loses it', async () => {
    const holder = (state: string) =>
      member('ORCA-1652', {
        state: 'idle',
        review: pr(1905, { state }),
        workItem: {
          provider: 'plane',
          identifier: 'ORCA-1652',
          title: 'Team sidebar',
          url: 'https://plane.example/ORCA-1652',
          status: 'In Progress',
          statusGroup: 'started'
        }
      })
    const host = fakeHost({
      1905: { state: 'merged', reason: 'merged', actor: null }
    })

    const alerts = await host.watch([
      { state: { agents: [holder('open')], project: project([queued(1905)]) } },
      { state: { agents: [holder('merged')], project: project([]) } },
      {
        state: { agents: [holder('merged')], project: project([queued(1905)]) }
      },
      { state: { agents: [holder('merged')], project: project([]) } }
    ])

    expect(alerts).toHaveLength(1)
    expect(alerts[0]).toContain('#1905 merged')
  })

  it("says a merge once when the queue's word comes before the member's review", async () => {
    const holder = (state: string) =>
      member('ORCA-1652', { state: 'idle', review: pr(1905, { state }) })
    const host = fakeHost({ 1905: { state: 'merged', reason: 'merged', actor: null } })

    const alerts = await host.watch([
      { state: { agents: [holder('open')], project: project([queued(1905)]) } },
      { state: { agents: [holder('open')], project: project([]) } },
      { state: { agents: [holder('merged')], project: project([]) } }
    ])

    // Why without the sweep line: it frees the idle member, an action of its own, not the merge again.
    expect(alerts.filter((line) => !line.includes('game sweep --close'))).toEqual([
      'alert #1905 merged from the queue: close its ticket and clean up its member.'
    ])
  })

  it("stays quiet for members paused by the lead's own STOP", async () => {
    const paused = {
      ticket: 'ORCA-1728',
      name: null,
      agent: 'claude',
      account: null,
      branch: null,
      lastState: 'working',
      resumable: true,
      runId: 'run_1',
      since: new Date(START - 10 * MIN).toISOString()
    }
    const host = fakeHost()

    const alerts = await host.watch([
      {
        state: {
          agents: [],
          pausedMembers: [paused],
          stopped: { since: new Date(START).toISOString(), by: 'lead' },
          project: project()
        }
      }
    ])

    expect(alerts).toEqual([])
  })
})

describe('orca game watch --lead: the queue-run budget (ORCA-1740)', () => {
  const at = (atMin: number, run: Record<string, unknown> | undefined): Read => ({
    state: { agents: [], project: project([queued(1906, run ? { run } : {})]) },
    atMin
  })

  it('stays quiet past an hour while the merge_group run keeps making progress', async () => {
    const host = fakeHost()

    const alerts = await host.watch([
      at(0, { failed: [], progressAt: START }),
      at(61, { failed: [], progressAt: START + 55 * MIN }),
      at(121, { failed: [], progressAt: START + 118 * MIN })
    ])

    expect(alerts).toEqual([])
  })

  it('alerts once when the run has had no job progress for its budget', async () => {
    const host = fakeHost()

    const alerts = await host.watch([
      at(0, { failed: [], progressAt: START }),
      at(30, { failed: [], progressAt: START + 10 * MIN }),
      at(71, { failed: [], progressAt: START + 10 * MIN }),
      at(90, { failed: [], progressAt: START + 10 * MIN })
    ])

    expect(alerts).toEqual([
      'alert #1906 queue run has had no job progress for 61+ min: check the merge_group run.'
    ])
  })

  it('alerts once when a job of the run failed, naming it', async () => {
    const host = fakeHost()
    const failed = [{ name: 'tests', runId: 42 }]

    const alerts = await host.watch([
      at(0, { failed: [], progressAt: START }),
      at(5, { failed, progressAt: START + 5 * MIN }),
      at(6, { failed, progressAt: START + 6 * MIN })
    ])

    expect(alerts).toEqual([
      'alert #1906 queue run has a failed job (tests; run 42): find the cause before it drops.'
    ])
  })
})

describe('orca game settle: the lead holds an alert on purpose (ORCA-1740)', () => {
  const idleNoPr = (state: string, more: Record<string, unknown> = {}) => ({
    agents: [
      member('ORCA-1728', {
        state,
        worktree: {
          id: 'wt',
          branch: 'fabolivark/orca-1728',
          displayName: 'orca-1728'
        },
        ...more
      })
    ],
    project: project()
  })

  it("keeps 'idle with no PR' quiet through idle and work while no PR is settled by design", async () => {
    const host = fakeHost()
    const said = await host.settle(
      'ORCA-1728',
      'no PR by design until #1896 merges',
      idleNoPr('idle')
    )

    const alerts = await host.watch([
      { state: idleNoPr('idle') },
      { state: idleNoPr('working') },
      { state: idleNoPr('idle') },
      { state: idleNoPr('working') },
      { state: idleNoPr('idle') }
    ])

    expect(said.join('\n')).toContain('ORCA-1728')
    expect(alerts).toEqual([])
  })

  it('ends the settle once the member needs the lead', async () => {
    const host = fakeHost()
    await host.settle('ORCA-1728', 'no PR by design until #1896 merges', idleNoPr('idle'))

    const alerts = await host.watch([
      { state: idleNoPr('idle') },
      { state: idleNoPr('idle', { limit: { resetsAt: null } }) }
    ])

    expect(alerts).toHaveLength(1)
    expect(alerts[0]).toContain('ORCA-1728 limited')
  })

  it('holds a ready PR the lead keeps back, and says it again at a new head', async () => {
    const ready = (headSha: string) => ({
      agents: [
        member('ORCA-1734', {
          review: pr(1907, {
            headSha,
            ready: { verdict: 'ready', why: 'PR #1907 is ready to merge' }
          })
        })
      ],
      project: project()
    })
    const host = fakeHost()
    await host.settle('#1907', 'held for captures', ready('sha-a'))

    const alerts = await host.watch([{ state: ready('sha-a') }, { state: ready('sha-b') }])

    expect(alerts).toEqual(['alert ORCA-1734 PR #1907 is ready to merge: queue it.'])
  })

  it('holds CI red on a PR whose member waits on another by plan, until its head moves', async () => {
    const red = (headSha: string) => ({
      agents: [
        member('CIN-88', {
          state: 'idle',
          review: pr(1331, { ci: 'failure', mergeState: 'blocked', headSha })
        })
      ],
      project: project()
    })
    const host = fakeHost()
    await host.settle('#1331', 'waiting on #1332', red('sha-a'))

    const alerts = await host.watch([{ state: red('sha-a') }, { state: red('sha-b') }])

    expect(alerts).toEqual([
      'alert CIN-88 CI red on #1331 open, merge state blocked: give it its next step now.'
    ])
  })

  it('says the alerts again once the lead clears its hold', async () => {
    const host = fakeHost()
    await host.settle('ORCA-1728', 'no PR by design until #1896 merges', idleNoPr('idle'))
    const cleared = await host.settle('ORCA-1728', null, idleNoPr('idle'), [['clear', true]])

    const alerts = await host.watch([{ state: idleNoPr('idle') }])

    expect(cleared.join('\n')).toContain('ORCA-1728 is no longer settled')
    expect(alerts).toEqual([
      'alert ORCA-1728 idle with no PR (none for fabolivark/orca-1728, none naming ORCA-1728 in merge queue): push'
    ])
  })

  it('lists the holds still in force', async () => {
    const host = fakeHost()
    await host.settle('ORCA-1728', 'no PR by design until #1896 merges', idleNoPr('idle'))

    const listed = await host.settle('', null, idleNoPr('idle'), [['list', true]])

    expect(listed.join('\n')).toMatch(/^ORCA-1728: no PR by design until #1896 merges \(since /)
  })

  it('refuses a subject the lead has no member, PR or queue entry for', async () => {
    const host = fakeHost()

    await expect(host.settle('ORCA-9999', 'by design', idleNoPr('idle'))).rejects.toThrow(
      /ORCA-9999/
    )
  })
})

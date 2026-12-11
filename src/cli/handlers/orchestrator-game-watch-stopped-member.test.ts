import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ORCHESTRATOR_GAME_WATCH_HANDLERS } from './orchestrator-game-watch'
import { RuntimeClientError, type RuntimeClient } from '../runtime-client'

const END = new RuntimeClientError('test_end', 'test ended')

const remote = { host: 'imac', environmentId: 'env_imac', stateKnown: true }
const worktree = {
  id: 'wt_1600',
  branch: 'fabolivark/orca-1600',
  displayName: 'ORCA-1600 second reviewer'
}

// The member this lead launched on imac, working when the lead stops it.
const launched = {
  paneKey: 'remote:ctx_1600',
  displayName: 'ORCA-1600 second reviewer',
  agentType: 'claude',
  state: 'working',
  toolName: null,
  isLeader: false,
  isMember: true,
  remote,
  worktree
}

// Its pane as imac still lists it after the stop: a found session, idle, with no lead.
const foundOf = (ticket: string) => ({
  paneKey: 'remote-found:env_imac:tab_1:leaf_1',
  displayName: `${ticket} second reviewer`,
  agentType: 'claude',
  state: 'idle',
  toolName: null,
  isLeader: false,
  isMember: true,
  found: true,
  remote,
  worktree: {
    ...worktree,
    branch: `fabolivark/${ticket.toLowerCase()}`,
    displayName: ticket
  }
})

/**
 * Runs `orca game watch --lead` over one `game.state` per fleet change, and returns its alert lines.
 * `secondsAt` is when each read happens, from the first; reads are a second apart without it.
 */
async function alertsOver(
  states: { agents: unknown[] }[],
  secondsAt: number[] = states.map((_, index) => index),
  host: { cursor: string[] | null; start?: number } = { cursor: null }
): Promise<string[]> {
  const output: string[] = []
  host.start ??= Date.now()
  const start = host.start
  let reads = 0
  vi.spyOn(Date, 'now').mockImplementation(() => start + (secondsAt[reads] ?? reads) * 1000)
  vi.spyOn(console, 'log').mockImplementation((line: string) => {
    output.push(line)
  })
  const waits = states.map((_, index) => ({
    version: index + 1,
    changed: index > 0
  }))
  const client = {
    call: async (method: string, params?: { alerts?: string[] }) => {
      if (method === 'orchestration.check') {
        return new Promise(() => {})
      }
      if (method === 'game.leadWatchCursor') {
        return { ok: true, result: { cursor: host.cursor ? { alerts: host.cursor } : null } }
      }
      if (method === 'game.leadWatchAck') {
        host.cursor = params?.alerts ?? []
        return { ok: true, result: { acked: true } }
      }
      if (method === 'game.state') {
        reads += 1
        return { ok: true, result: { ...states.shift(), lead: { cap: 4 } } }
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
  return output.filter((line) => line.startsWith('alert ') && !line.startsWith('alert watch'))
}

describe('orca game watch --lead: a member the lead stopped (ORCA-1620)', () => {
  beforeEach(() => {
    vi.stubEnv('ORCA_TERMINAL_HANDLE', 'term_lead')
    vi.stubEnv('ORCA_PANE_KEY', 'pane-lead')
    vi.spyOn(process, 'exit').mockImplementation((() => {}) as never)
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
  })

  it('prints nothing when its pane on the host comes back as a found leftover after the stop', async () => {
    const alerts = await alertsOver([
      { agents: [launched] },
      { agents: [] },
      { agents: [foundOf('ORCA-1600')] }
    ])

    expect(alerts).toEqual([])
  })

  it('prints nothing when the read that loses the member already lists its leftover', async () => {
    const alerts = await alertsOver([{ agents: [launched] }, { agents: [foundOf('ORCA-1600')] }])

    expect(alerts).toEqual([])
  })

  it('alerts the leftover again once a new member of the lead holds its ticket', async () => {
    const relaunched = { ...launched, paneKey: 'remote:ctx_1600b' }
    const alerts = await alertsOver([
      { agents: [launched] },
      { agents: [] },
      { agents: [relaunched, foundOf('ORCA-1600')] }
    ])

    expect(alerts).toEqual([
      expect.stringMatching(/^alert ORCA-1600 leftover on imac \(idle, no lead\)/)
    ])
  })

  it('alerts a leftover it held quiet once a new member of the lead holds its ticket', async () => {
    const relaunched = { ...launched, paneKey: 'remote:ctx_1600b' }
    const alerts = await alertsOver([
      { agents: [launched] },
      { agents: [foundOf('ORCA-1600')] },
      { agents: [relaunched, foundOf('ORCA-1600')] }
    ])

    expect(alerts).toEqual([
      expect.stringMatching(/^alert ORCA-1600 leftover on imac \(idle, no lead\)/)
    ])
  })

  // Why: a pane still listed past the release grace outlived its release, so the lead must hear of it (ORCA-1623).
  it('holds the leftover quiet a minute after the stop, and alerts it once past two minutes', async () => {
    const found = foundOf('ORCA-1600')
    const quietAtOneMinute = await alertsOver(
      [{ agents: [launched] }, { agents: [] }, { agents: [found] }],
      [0, 1, 61]
    )
    vi.restoreAllMocks()
    vi.spyOn(process, 'exit').mockImplementation((() => {}) as never)
    const pastTwoMinutes = await alertsOver(
      [
        { agents: [launched] },
        { agents: [] },
        { agents: [found] },
        { agents: [found] },
        { agents: [found] }
      ],
      [0, 1, 61, 125, 190]
    )

    expect(quietAtOneMinute).toEqual([])
    expect(pastTwoMinutes).toEqual([
      expect.stringMatching(/^alert ORCA-1600 leftover on imac \(idle, no lead\)/)
    ])
  })

  it('alerts once a leftover the host first lists past two minutes after the stop', async () => {
    const alerts = await alertsOver(
      [{ agents: [launched] }, { agents: [] }, { agents: [foundOf('ORCA-1600')] }],
      [0, 1, 125]
    )

    expect(alerts).toEqual([
      expect.stringMatching(/^alert ORCA-1600 leftover on imac \(idle, no lead\)/)
    ])
  })

  // Why: the lead re-arms its watch after a compaction, and the cursor on its host holds the quiet key.
  it('alerts the leftover once past two minutes when the watch restarted within them', async () => {
    const found = foundOf('ORCA-1600')
    const host: { cursor: string[] | null; start?: number } = { cursor: null }
    const before = await alertsOver(
      [{ agents: [launched] }, { agents: [] }, { agents: [found] }],
      [0, 1, 30],
      host
    )
    vi.restoreAllMocks()
    vi.spyOn(process, 'exit').mockImplementation((() => {}) as never)
    const atRestart = await alertsOver([{ agents: [found] }], [60], host)
    vi.restoreAllMocks()
    vi.spyOn(process, 'exit').mockImplementation((() => {}) as never)
    const after = await alertsOver([{ agents: [found] }, { agents: [found] }], [90, 125], host)

    expect([before, atRestart]).toEqual([[], []])
    expect(after).toEqual([
      expect.stringMatching(/^alert ORCA-1600 leftover on imac \(idle, no lead\)/)
    ])
  })

  it('still alerts a leftover whose ticket no member of this lead held', async () => {
    const alerts = await alertsOver([{ agents: [launched] }, { agents: [foundOf('ORCA-1601')] }])

    expect(alerts).toEqual([
      expect.stringMatching(/^alert ORCA-1601 leftover on imac \(idle, no lead\)/)
    ])
  })
})

describe('orca game watch --lead: one alert per found member (ORCA-1664)', () => {
  beforeEach(() => {
    vi.stubEnv('ORCA_TERMINAL_HANDLE', 'term_lead')
    vi.stubEnv('ORCA_PANE_KEY', 'pane-lead')
    vi.spyOn(process, 'exit').mockImplementation((() => {}) as never)
  })
  afterEach(() => {
    vi.restoreAllMocks()
    vi.unstubAllEnvs()
  })

  const silent = (agent: ReturnType<typeof foundOf>) => ({
    ...agent,
    state: 'unknown',
    remote: { ...remote, stateKnown: false }
  })

  it('alerts a leftover with one line, not one per condition it meets', async () => {
    const alerts = await alertsOver([{ agents: [] }, { agents: [foundOf('ORCA-715')] }])

    expect(alerts).toEqual([expect.stringMatching(/^alert ORCA-715 leftover on imac/)])
  })

  it('does not alert a leftover again after its host stops answering and comes back', async () => {
    const alerts = await alertsOver([
      { agents: [] },
      { agents: [foundOf('ORCA-715')] },
      { agents: [silent(foundOf('ORCA-715'))] },
      { agents: [foundOf('ORCA-715')] }
    ])

    expect(alerts).toEqual([expect.stringMatching(/^alert ORCA-715 leftover on imac/)])
  })
})

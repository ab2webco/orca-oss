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

/** Runs `orca game watch --lead` over one `game.state` per fleet change, and returns its alert lines. */
async function alertsOver(states: { agents: unknown[] }[]): Promise<string[]> {
  const output: string[] = []
  vi.spyOn(console, 'log').mockImplementation((line: string) => {
    output.push(line)
  })
  const waits = states.map((_, index) => ({
    version: index + 1,
    changed: index > 0
  }))
  const client = {
    call: async (method: string) => {
      if (method === 'orchestration.check') {
        return new Promise(() => {})
      }
      if (method === 'game.leadWatchCursor') {
        return { ok: true, result: { cursor: null } }
      }
      if (method === 'game.leadWatchAck') {
        return { ok: true, result: { acked: true } }
      }
      if (method === 'game.state') {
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
      expect.stringMatching(/^alert ORCA-1600 idle with no PR .*leftover on imac/),
      expect.stringMatching(/^alert ORCA-1600 leftover on imac: no lead runs it/)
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
      expect.stringMatching(/^alert ORCA-1600 idle with no PR .*leftover on imac/),
      expect.stringMatching(/^alert ORCA-1600 leftover on imac: no lead runs it/)
    ])
  })

  it('still alerts a leftover whose ticket no member of this lead held', async () => {
    const alerts = await alertsOver([{ agents: [launched] }, { agents: [foundOf('ORCA-1601')] }])

    expect(alerts).toEqual([
      expect.stringMatching(/^alert ORCA-1601 idle with no PR .*leftover on imac/),
      'alert ORCA-1601 leftover on imac: no lead runs it; agent idle: free it with orca game sweep --close.'
    ])
  })
})

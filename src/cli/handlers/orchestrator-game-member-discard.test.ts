import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { ORCHESTRATOR_GAME_RESUME_MEMBERS_HANDLERS } from './orchestrator-game-resume-members'
import type { RuntimeClient } from '../runtime-client'

const LEAD = { paneKey: 'tab:lead', state: 'idle', isLeader: true, displayName: 'Lead' }

const paused = (ticket: string) => ({
  ticket,
  name: `Merlin · ${ticket}`,
  agent: 'claude',
  branch: ticket.toLowerCase(),
  lastState: 'working',
  resumable: true,
  runId: 'run_1',
  since: '2026-11-30T10:00:00.000Z'
})

/** A runtime whose discard frees only what its store holds, as `GameMemberResume.discard` does. */
function fakeClient(args: {
  store: string[]
  pausedMembers?: unknown[]
  queued?: string[]
  olderHost?: boolean
}) {
  const calls: [string, Record<string, unknown>][] = []
  const store = new Set(args.store)
  const client = {
    call: async (method: string, params: Record<string, unknown> = {}) => {
      calls.push([method, params])
      if (method === 'game.state') {
        return {
          ok: true,
          result: {
            config: { mode: 'on' },
            agents: [LEAD],
            lead: { autostart: false, cap: 4, agent: 'claude' },
            pausedMembers: args.pausedMembers ?? [],
            ...(args.queued
              ? {
                  queuedMembers: args.queued.map((ticket, index) => ({
                    ticket,
                    name: `Merlin · ${ticket}`,
                    position: index + 1,
                    waitingOn: 'ORCA-1'
                  }))
                }
              : {}),
            ...(args.olderHost ? {} : { savedMemberTickets: [...store] })
          }
        }
      }
      if (method === 'game.memberDiscard') {
        const asked = params.tickets as string[] | 'all'
        const discarded = [...store].filter((one) => asked === 'all' || asked.includes(one))
        discarded.forEach((one) => store.delete(one))
        const withdrawn = discarded.filter((one) => args.queued?.includes(one))
        return {
          ok: true,
          result: { discarded, setAside: null, ...(withdrawn.length > 0 ? { withdrawn } : {}) }
        }
      }
      return { ok: true, result: {} }
    }
  } as unknown as RuntimeClient
  return { client, calls }
}

const run = (client: RuntimeClient, flags: [string, string | boolean][], json: boolean) =>
  ORCHESTRATOR_GAME_RESUME_MEMBERS_HANDLERS['game resume-members']({
    flags: new Map(flags),
    client,
    cwd: '/repo',
    json
  })

const DISCARD: [string, string | boolean] = ['discard', true]
const DRY_RUN: [string, string | boolean] = ['dry-run', true]

describe('orca game resume-members --discard agrees with its --dry-run (ORCA-1542)', () => {
  const env = { ...process.env }
  let output: string[] = []
  const takeOutput = (): string => {
    const text = output.join('')
    output = []
    return text
  }

  beforeEach(() => {
    output = []
    vi.spyOn(console, 'log').mockImplementation((line: string) => {
      output.push(line)
    })
    process.env.ORCA_WORKTREE_ID = 'wt1'
    process.env.ORCA_TERMINAL_HANDLE = 'h1'
    process.env.ORCA_PANE_KEY = 'tab:lead'
  })

  afterEach(() => {
    vi.restoreAllMocks()
    process.env = { ...env }
    process.exitCode = undefined
  })

  // Why: the dry run offered to free a finished member nothing was saved for, and the real run freed nothing.
  it('says a named ticket has nothing saved, in the dry run and the real run alike', async () => {
    const { client, calls } = fakeClient({ store: [] })
    const named: [string, string | boolean] = ['tickets', 'ORCA-1172']

    await run(client, [DISCARD, named, DRY_RUN], true)
    const dryRun = JSON.parse(takeOutput()).result
    await run(client, [DISCARD, named, DRY_RUN], false)
    const dryText = takeOutput()
    await run(client, [DISCARD, named], false)

    expect(dryRun).toMatchObject({ wouldFree: [], unsaved: ['ORCA-1172'] })
    expect(dryText).toBe('Would free 0: none · nothing saved to free: ORCA-1172')
    expect(takeOutput()).toBe('Freed 0: none · nothing saved to free: ORCA-1172')
    expect(calls.map(([m]) => m)).not.toContain('game.memberDiscard')
  })

  it('frees a finished member the dry run offered, though no list shows it', async () => {
    const { client } = fakeClient({ store: ['ORCA-1172'] })
    const named: [string, string | boolean] = ['tickets', 'ORCA-1172']

    await run(client, [DISCARD, named, DRY_RUN], true)
    const dryRun = JSON.parse(takeOutput()).result
    await run(client, [DISCARD, named], true)
    const freed = JSON.parse(takeOutput()).result
    await run(client, [DISCARD, named, DRY_RUN], true)

    expect(dryRun).toMatchObject({ wouldFree: ['ORCA-1172'], unsaved: [] })
    expect(freed).toMatchObject({ discarded: ['ORCA-1172'], unsaved: [] })
    expect(JSON.parse(takeOutput()).result).toMatchObject({
      wouldFree: [],
      unsaved: ['ORCA-1172']
    })
  })

  it('names what an older host freed nothing for, since it sends no saved tickets', async () => {
    const { client } = fakeClient({ store: [], olderHost: true })

    await run(client, [DISCARD, ['tickets', 'ORCA-1172']], true)

    expect(JSON.parse(takeOutput()).result).toMatchObject({
      discarded: [],
      unsaved: ['ORCA-1172']
    })
  })

  it('offers every saved record when it frees them all, finished ones too', async () => {
    const { client } = fakeClient({ store: ['CIN-1', 'CIN-9'], pausedMembers: [paused('CIN-1')] })

    await run(client, [DISCARD, DRY_RUN], true)
    const dryRun = JSON.parse(takeOutput()).result
    await run(client, [DISCARD], true)

    expect(dryRun).toMatchObject({ wouldFree: ['CIN-1', 'CIN-9'] })
    expect(JSON.parse(takeOutput()).result).toMatchObject({ discarded: ['CIN-1', 'CIN-9'] })
  })

  // Why (ORCA-1037): the real run withdrew a queued member's start, and the dry run never said it would.
  it('says it would withdraw a queued start, and withdraws nothing', async () => {
    const { client, calls } = fakeClient({ store: ['ORCA-976'], queued: ['ORCA-976'] })
    const named: [string, string | boolean] = ['tickets', 'ORCA-976']

    await run(client, [DISCARD, named, DRY_RUN], true)
    const dryRun = JSON.parse(takeOutput()).result
    await run(client, [DISCARD, named, DRY_RUN], false)
    const dryText = takeOutput()
    const callsOfDryRuns = calls.map(([m]) => m)
    await run(client, [DISCARD, named], false)

    expect(callsOfDryRuns).not.toContain('game.memberDiscard')
    expect(dryRun).toMatchObject({ wouldFree: ['ORCA-976'], wouldWithdraw: ['ORCA-976'] })
    expect(dryText).toBe(
      'Would free 1: ORCA-976\nWould withdraw the queued start of ORCA-976; it never starts.'
    )
    expect(takeOutput()).toBe(
      'Freed 1: ORCA-976\nWithdrew the queued start of ORCA-976; it never starts.'
    )
  })
})

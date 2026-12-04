import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { RuntimeClientError, type RuntimeClient } from '../runtime-client'
import { watchAsLead } from './orchestrator-game-watch'
import { LEAD_WATCH_SETTLE_MS, type LeadWatchDeps } from './orchestrator-game-lead-watch'
import { parseGameLead } from '../../shared/orchestrator-game-lead'

const END = new RuntimeClientError('test_end', 'test ended')

const leadState = (
  compactions: { sessionId: string; count: number } | null,
  lead: Record<string, unknown> = {}
) => ({
  role: 'lead',
  agents: [],
  config: { mode: 'on', scene: 'office' },
  sources: { mode: 'default' },
  warnings: [],
  worktree: null,
  lead: { cap: 4, ...lead },
  leadCompactions: compactions && { ...compactions, lastAt: '2026-12-03T20:00:00Z' }
})

/** One host: each fleet wait changes, a state read takes the next state, and every board call is logged. */
function fakeHost(states: unknown[], cursors: Map<string, string[]>, waits = states.length) {
  const asked: unknown[] = []
  const saved: string[] = []
  let left = waits
  const queue = [...states]
  const client = {
    call: async (method: string, params: Record<string, unknown>) => {
      switch (method) {
        case 'game.leadWatchCursor': {
          const alerts = cursors.get(params.key as string)
          return { ok: true, result: { cursor: alerts ? { alerts, at: 'x' } : null } }
        }
        case 'game.leadWatchAck':
          cursors.set(params.key as string, [...(params.alerts as string[])])
          return { ok: true, result: { acked: true } }
        case 'game.state':
          return { ok: true, result: queue.length > 1 ? queue.shift() : queue[0] }
        case 'game.handoffSave':
          saved.push(params.text as string)
          return { ok: true, result: { path: '/handoffs/project.md' } }
        case 'game.ownerAsk':
          asked.push(params)
          return { ok: true, result: { question: { id: `oq_${asked.length}` } } }
        case 'game.fleetWait':
          if (left-- <= 0) {
            throw END
          }
          return { ok: true, result: { version: waits - left, changed: true } }
        default:
          throw new RuntimeClientError('method_not_found', method)
      }
    }
  } as unknown as RuntimeClient
  return { client, asked, saved }
}

function fakeDeps() {
  const clock = { now: Date.parse('2026-12-03T20:00:00Z') }
  const lines: string[] = []
  const deps: LeadWatchDeps = {
    // Why each read past the settle window: a just-connected watch holds every alert as told.
    now: () => (clock.now += LEAD_WATCH_SETTLE_MS + 1),
    sleep: async (ms) => {
      clock.now += ms
    },
    print: (line) => {
      lines.push(line)
    }
  }
  return { lines, deps }
}

async function watch(states: unknown[], cursors = new Map<string, string[]>()) {
  const host = fakeHost(states, cursors)
  const { lines, deps } = fakeDeps()
  await expect(watchAsLead(host.client, async () => [], deps)).rejects.toBe(END)
  return {
    ...host,
    lines: lines.filter((line) => line.startsWith('alert ') && !line.startsWith('alert watch'))
  }
}

beforeEach(() => {
  vi.stubEnv('ORCA_PANE_KEY', 'pane-lead')
  vi.stubEnv('ORCA_TERMINAL_HANDLE', 'term_lead')
})

afterEach(() => {
  vi.unstubAllEnvs()
})

describe('the lead watch at the compaction limit (ORCA-1338)', () => {
  it('writes the handoff, asks the person and tells the lead once per conversation, across a restart', async () => {
    const cursors = new Map<string, string[]>()
    const atLimit = leadState({ sessionId: 's-1', count: 3 })

    const first = await watch([atLimit, leadState({ sessionId: 's-1', count: 4 })], cursors)
    const restarted = await watch([leadState({ sessionId: 's-1', count: 4 })], cursors)

    expect(first.saved).toHaveLength(1)
    expect(first.asked).toEqual([
      expect.objectContaining({
        question:
          "The lead's conversation reached 3 compactions, at its limit of 3. Start a fresh lead from its handoff?",
        options: ['Yes, start a fresh lead', 'Not now'],
        context: 'Handoff: /handoffs/project.md'
      })
    ])
    expect(first.lines).toEqual([
      "alert The lead's conversation reached 3 compactions, at its limit of 3. Handoff: /handoffs/project.md. Asked the person oq_1 whether to start a fresh lead. On a yes, close this pane and run orca game lead --fresh in a new Claude Agent Teams tab."
    ])
    expect([restarted.saved, restarted.asked, restarted.lines]).toEqual([[], [], []])
  })

  it('asks once when a read in between cannot count, as after an Orca restart', async () => {
    const { saved, asked } = await watch([
      leadState({ sessionId: 's-1', count: 3 }),
      leadState(null),
      leadState({ sessionId: 's-1', count: 3 })
    ])

    expect([saved, asked]).toEqual([[expect.any(String)], [expect.anything()]])
  })

  it('acts again for a new conversation that reaches the limit', async () => {
    const { asked } = await watch([
      leadState({ sessionId: 's-1', count: 3 }),
      leadState({ sessionId: 's-2', count: 3 })
    ])

    expect(asked).toHaveLength(2)
  })

  it.each([
    ['below the default limit', leadState({ sessionId: 's-1', count: 2 })],
    ['unknown, since no hook reached the host', leadState(null)],
    [
      'below a project limit of 5',
      leadState({ sessionId: 's-1', count: 4 }, { compactionLimit: 5 })
    ],
    ['read by a member', { ...leadState({ sessionId: 's-1', count: 9 }), role: 'member' }]
  ])('does nothing when the count is %s', async (_label, state) => {
    const { saved, asked, lines } = await watch([state])

    expect([saved, asked, lines]).toEqual([[], [], []])
  })

  it('offers under freshLeadAtLimit: auto too, since rotate-lead is not in Orca yet', async () => {
    const { asked, lines } = await watch([
      leadState({ sessionId: 's-1', count: 2 }, { compactionLimit: 2, freshLeadAtLimit: 'auto' })
    ])

    expect(asked).toHaveLength(1)
    expect(lines[0]).toContain('at its limit of 2')
    expect(lines[0]).toContain('run orca game lead --fresh')
  })
})

describe('orca.yaml compaction keys (ORCA-1338)', () => {
  it('reads compactionLimit and freshLeadAtLimit, and warns on a bad value', () => {
    expect(parseGameLead({ compactionLimit: 5, freshLeadAtLimit: 'auto' })).toEqual({
      value: { compactionLimit: 5, freshLeadAtLimit: 'auto' },
      warnings: []
    })
    expect(parseGameLead({ compactionLimit: 0, freshLeadAtLimit: 'always' }).warnings).toEqual([
      'orchestratorGame.orchestrator.compactionLimit must be a whole number from 1 to 50',
      'orchestratorGame.orchestrator.freshLeadAtLimit must be offer or auto'
    ])
  })
})

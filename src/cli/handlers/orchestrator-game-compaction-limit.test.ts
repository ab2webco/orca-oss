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
type HostOpts = {
  answer?: string | null
  hasRotate?: boolean
  rotateFails?: boolean
  askFails?: boolean
  rotation?: Record<string, unknown>
  hasDecisions?: boolean
}

function fakeHost(
  states: unknown[],
  cursors: Map<string, string[]>,
  opts: HostOpts = {},
  waits = states.length
) {
  const asked: unknown[] = []
  const saved: string[] = []
  const rotations: unknown[] = []
  const decisions: Record<string, unknown>[] = []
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
          if (opts.askFails) {
            throw new RuntimeClientError('runtime_error', 'board is busy')
          }
          asked.push(params)
          return { ok: true, result: { question: { id: `oq_${asked.length}` } } }
        case 'game.ownerQuestion':
          return {
            ok: true,
            result: { question: { answer: opts.answer ? { text: opts.answer } : null } }
          }
        case 'game.rotateLead':
          if (opts.hasRotate === false) {
            throw new RuntimeClientError('method_not_found', method)
          }
          rotations.push(params)
          if (opts.rotateFails) {
            throw new RuntimeClientError(
              'runtime_error',
              "Only the project's live lead can rotate it"
            )
          }
          return {
            ok: true,
            result: opts.rotation ?? { rotated: true, lead: 'term_new', closed: 'term_lead' }
          }
        case 'game.decisionAdd':
          if (!opts.hasDecisions) {
            throw new RuntimeClientError('method_not_found', method)
          }
          decisions.push(params)
          return { ok: true, result: { decision: { id: 'dec_1' } } }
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
  return { client, asked, saved, rotations, decisions }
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

async function watch(
  states: unknown[],
  cursors = new Map<string, string[]>(),
  opts: HostOpts = {}
) {
  const host = fakeHost(states, cursors, opts)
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
      "alert The lead's conversation reached 3 compactions, at its limit of 3. Handoff: /handoffs/project.md. Asked the person oq_1 whether to start a fresh lead; on a yes this watch runs orca game rotate-lead."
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

  it("rotates on the person's yes, and not before it", async () => {
    const atLimit = leadState({ sessionId: 's-1', count: 3 })
    const waiting = await watch([atLimit, atLimit], new Map(), { answer: null })
    const yes = await watch([atLimit, atLimit], new Map(), { answer: 'Yes, start a fresh lead' })

    expect(waiting.rotations).toEqual([])
    expect(yes.rotations).toHaveLength(1)
    expect(yes.lines.at(-1)).toBe(
      "alert Rotated: the fresh lead term_new took over this project's Run, and Orca closes term_lead in a few seconds."
    )
  })

  it('asks the host once when the rotation fails after a yes, and says so once', async () => {
    const atLimit = leadState({ sessionId: 's-1', count: 3 })

    const { rotations, lines } = await watch([atLimit, atLimit, atLimit, atLimit], new Map(), {
      answer: 'Yes, start a fresh lead',
      rotateFails: true
    })

    expect(rotations).toHaveLength(1)
    expect(lines.filter((line) => line.includes('Could not rotate'))).toEqual([
      "alert Could not rotate the lead (Only the project's live lead can rotate it): run orca game rotate-lead."
    ])
  })

  it('says the question failed and waits on no answer when the ask fails', async () => {
    const atLimit = leadState({ sessionId: 's-1', count: 3 })

    const { rotations, lines } = await watch([atLimit, atLimit], new Map(), {
      askFails: true,
      answer: 'Yes, start a fresh lead'
    })

    expect(lines[0]).toContain(
      'Could not ask the person (board is busy): ask with orca game ask-owner'
    )
    expect(rotations).toEqual([])
  })

  it('does not rotate when the person answers not now', async () => {
    const atLimit = leadState({ sessionId: 's-1', count: 3 })

    const { rotations } = await watch([atLimit, atLimit], new Map(), { answer: 'Not now' })

    expect(rotations).toEqual([])
  })

  it('rotates at once under freshLeadAtLimit: auto and leaves no question pending (ORCA-1809)', async () => {
    const { rotations, asked, decisions, lines } = await watch(
      [leadState({ sessionId: 's-1', count: 2 }, { compactionLimit: 2, freshLeadAtLimit: 'auto' })],
      new Map(),
      { hasDecisions: true }
    )

    expect(rotations).toHaveLength(1)
    expect(asked).toEqual([])
    expect(decisions).toEqual([
      expect.objectContaining({
        decision:
          "The lead's conversation reached 2 compactions, at its limit of 2. Orca tries to start a fresh lead by itself, as freshLeadAtLimit is auto.",
        evidence: 'Handoff: /handoffs/project.md'
      })
    ])
    expect(lines[0]).toContain('Rotated: the fresh lead term_new')
  })

  // ORCA-1837: the automatic rotation said only "Rotated" when the fresh lead got another account.
  it("says which account the fresh lead runs on when it is not the outgoing lead's", async () => {
    const accountNote =
      'The fresh lead runs on default@example.com, not on lead@example.com like the outgoing lead.'
    const { lines } = await watch(
      [leadState({ sessionId: 's-1', count: 2 }, { compactionLimit: 2, freshLeadAtLimit: 'auto' })],
      new Map(),
      { rotation: { rotated: true, lead: 'term_new', closed: 'term_lead', accountNote } }
    )

    expect(lines[0]).toContain(`in a few seconds. ${accountNote}`)
  })

  it('rotates under auto on a host with no decision trail', async () => {
    const { rotations, asked } = await watch([
      leadState({ sessionId: 's-1', count: 2 }, { compactionLimit: 2, freshLeadAtLimit: 'auto' })
    ])

    expect([rotations.length, asked]).toEqual([1, []])
  })

  it('records a refused rotation as not done, once, and tells the person in the Inbox', async () => {
    const atLimit = leadState(
      { sessionId: 's-1', count: 2 },
      { compactionLimit: 2, freshLeadAtLimit: 'auto' }
    )

    const { rotations, asked, decisions } = await watch([atLimit, atLimit, atLimit], new Map(), {
      hasDecisions: true,
      rotation: { rotated: false, reason: 'unsent', lead: null }
    })

    const refused =
      "Not rotated: text is typed in this lead's input box. Send or clear it, then run orca game rotate-lead again."
    expect(rotations).toHaveLength(1)
    expect(decisions.map((one) => one.decision)).toEqual([
      expect.stringContaining('Orca tries to start a fresh lead by itself'),
      `No fresh lead took over: ${refused}`
    ])
    expect(asked).toEqual([
      expect.objectContaining({
        question: `The lead's conversation reached 2 compactions, at its limit of 2. ${refused}`,
        options: ['OK']
      })
    ])
  })

  it('records no failure when the fresh lead took over but the old pane keeps typed text', async () => {
    const { decisions, asked } = await watch(
      [leadState({ sessionId: 's-1', count: 2 }, { compactionLimit: 2, freshLeadAtLimit: 'auto' })],
      new Map(),
      { hasDecisions: true, rotation: { rotated: false, reason: 'unsent', lead: 'term_new' } }
    )

    expect(decisions).toHaveLength(1)
    expect(asked).toEqual([
      expect.objectContaining({
        question: expect.stringContaining(
          'The fresh lead term_new took over, but this pane stays open'
        ),
        options: ['OK']
      })
    ])
  })

  it('says why in the Inbox when the request to rotate fails under auto', async () => {
    const { asked } = await watch(
      [leadState({ sessionId: 's-1', count: 2 }, { compactionLimit: 2, freshLeadAtLimit: 'auto' })],
      new Map(),
      { rotateFails: true }
    )

    expect(asked).toEqual([
      expect.objectContaining({
        question: expect.stringContaining(
          "Could not rotate the lead (Only the project's live lead can rotate it)"
        ),
        options: ['OK']
      })
    ])
  })

  it("tells the lead why the new tab did not take over, and leaves the person's notice to the host (ORCA-1607)", async () => {
    const { asked, lines } = await watch(
      [leadState({ sessionId: 's-1', count: 2 }, { compactionLimit: 2, freshLeadAtLimit: 'auto' })],
      new Map(),
      {
        rotation: {
          rotated: false,
          reason: 'not-registered',
          lead: 'term_new',
          cause: 'not-ready',
          detail: 'never took its prompt (the tab term_new never reached an idle Claude)',
          ownerTold: true
        }
      }
    )

    expect(asked).toEqual([])
    expect(lines[0]).toContain(
      'Not rotated: the new tab term_new never took its prompt (the tab term_new never reached an idle Claude), so Orca closed it and this lead keeps leading. The person has the same notice in the Inbox.'
    )
  })

  it('still tells the person under auto when the host could not (ORCA-1607)', async () => {
    const { asked, lines } = await watch(
      [leadState({ sessionId: 's-1', count: 2 }, { compactionLimit: 2, freshLeadAtLimit: 'auto' })],
      new Map(),
      {
        rotation: {
          rotated: false,
          reason: 'not-registered',
          lead: 'term_new',
          cause: 'not-registered',
          detail: 'did not become the lead within 150 s',
          ownerTold: false
        }
      }
    )

    expect(asked).toEqual([expect.objectContaining({ options: ['OK'] })])
    expect(lines[0]).toContain('Orca could not tell the person: tell them.')
  })

  it('reads a failed rotation from a host older than ORCA-1607', async () => {
    const atLimit = leadState({ sessionId: 's-1', count: 3 })

    const { lines } = await watch([atLimit, atLimit], new Map(), {
      answer: 'Yes, start a fresh lead',
      rotation: { rotated: false, reason: 'not-registered', lead: 'term_new' }
    })

    expect(lines.at(-1)).toBe(
      'alert Not rotated: the new tab term_new did not become the lead within 2 minutes, so Orca closed it and this lead keeps leading.'
    )
  })

  it('says to rotate by hand on a host without rotate-lead', async () => {
    const { lines } = await watch(
      [leadState({ sessionId: 's-1', count: 2 }, { compactionLimit: 2, freshLeadAtLimit: 'auto' })],
      new Map(),
      { hasRotate: false }
    )

    expect(lines[0]).toContain(
      'cannot rotate the lead in one step: close this pane and run orca game lead --fresh'
    )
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

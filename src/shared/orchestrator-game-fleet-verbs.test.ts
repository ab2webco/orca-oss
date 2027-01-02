import { describe, expect, it, vi } from 'vitest'

import {
  gameFleetReportOf,
  gameFleetRowOf,
  gameWavePlanOf,
  memberPhaseOf,
  ticketInText
} from './orchestrator-game-fleet-verbs'
import { gamePushPlanOf } from './orchestrator-game-push-plan'
import { gameSweepOf } from './orchestrator-game-sweep'
import { gameStopTargetsOf } from './orchestrator-game-stop-targets'
import { DEFAULT_GAME_LEAD } from './orchestrator-game-lead'
import type { GameAgent, GameReview, GameWorkItem } from './orchestrator-game-state'
import type { GameMemberLaunch } from './orchestrator-game-member-launch'

const review = (state: GameReview['state'], ci: GameReview['ci'] = 'success'): GameReview => ({
  provider: 'github',
  number: 41,
  title: 'Cartelera',
  url: 'https://github.com/o/r/pull/41',
  state,
  ci
})

const ticket = (
  identifier: string,
  statusGroup: GameWorkItem['statusGroup'],
  status = 'In Progress'
): GameWorkItem => ({
  provider: 'jira',
  identifier,
  title: 'Cartelera page',
  url: `https://jira/${identifier}`,
  status,
  statusGroup
})

const member = (overrides: Partial<GameAgent>): GameAgent => ({
  paneKey: 'p',
  displayName: 'CIN-1 Cartelera',
  agentType: 'claude',
  state: 'working',
  toolName: null,
  isLeader: false,
  isMember: true,
  terminalHandle: 'term_1',
  ...overrides
})

const lead: GameAgent = {
  paneKey: 'lead',
  displayName: 'Lead',
  agentType: 'claude',
  state: 'idle',
  toolName: null,
  isLeader: true,
  terminalHandle: 'term_lead'
}

const todo = (items: { id: string; group?: GameWorkItem['statusGroup'] }[]) => ({
  reviews: null,
  todo: {
    provider: 'jira',
    total: items.length,
    url: null,
    items: items.map((item) => ({
      ...item,
      title: `${item.id} title`,
      url: `https://jira/${item.id}`
    }))
  }
})

const finished = member({
  paneKey: 'f',
  displayName: 'CIN-9 Done',
  state: 'done',
  terminalHandle: 'term_9',
  review: review('merged'),
  workItem: ticket('CIN-9', 'review', 'QA'),
  worktree: { id: 'wt9', branch: 'cin-9', displayName: 'cin-9' }
})

const AUDIT_LAUNCH: GameMemberLaunch = {
  model: 'Sonnet 5.5',
  effort: 'medium',
  chosenBy: { by: 'lead', kind: 'audit', source: 'flag' }
}

describe('memberPhaseOf', () => {
  it('is finished only with a merged PR and a ticket in review or done, or no ticket', () => {
    expect(memberPhaseOf(finished)).toBe('finished')
    expect(memberPhaseOf(member({ state: 'idle', review: review('merged') }))).toBe('finished')
    expect(
      memberPhaseOf(member({ review: review('merged'), workItem: ticket('CIN-1', 'in_progress') }))
    ).toBe('working')
    expect(memberPhaseOf(member({ state: 'waiting', review: review('open') }))).toBe('needs-you')
    expect(memberPhaseOf(member({ state: 'done' }))).toBe('idle')
    expect(memberPhaseOf(member({ state: 'idle' }))).toBe('idle')
  })
})

// Why (ORCA-862): sweep listed a member `game state` showed working, so --close would have freed it.
describe('a member its live state reports busy', () => {
  const busy = [
    member({ paneKey: 'm', displayName: 'CIN-3', review: review('merged') }),
    member({
      paneKey: 'remote:ctx_8eba552ae8ed',
      displayName: 'CIN-1295',
      lastActivityAt: '2026-10-29T19:34:00.000Z',
      launch: AUDIT_LAUNCH,
      remote: { host: 'imac', stateKnown: true, ticketDone: true }
    }),
    member({ paneKey: 'q', displayName: 'CIN-4', state: 'waiting', review: review('merged') })
  ]

  it('is never finished, so sweep leaves it and the fleet keeps its slot', () => {
    expect(busy.map(memberPhaseOf)).toEqual(['working', 'working', 'needs-you'])
    expect(gameSweepOf({ lead: DEFAULT_GAME_LEAD, agents: busy })).toEqual([])
    const fleet = gameFleetReportOf({ lead: { ...DEFAULT_GAME_LEAD, cap: 3 }, agents: busy })
    expect(fleet.counts.finished).toBe(0)
    expect(fleet.running).toBe(3)
  })

  it('is swept once it stops, with its host, last activity and why', () => {
    const [swept] = gameSweepOf({
      lead: DEFAULT_GAME_LEAD,
      agents: [{ ...busy[1]!, state: 'idle' }]
    })

    expect(swept?.reason).toBe('its home Run completed the audit task, no PR needed; agent idle')
    expect(swept?.row).toEqual(
      expect.objectContaining({ host: 'imac', lastActivityAt: '2026-10-29T19:34:00.000Z' })
    )
  })
})

describe('limited members', () => {
  const RESET = Date.UTC(2026, 9, 16, 15, 30)
  const limited = member({
    paneKey: 'l',
    displayName: 'CIN-5 Stuck',
    state: 'idle',
    limit: { resetsAt: RESET }
  })

  it('puts a member its account limit stopped in its own phase, after needs-you, still holding a slot', () => {
    expect(memberPhaseOf(limited)).toBe('limited')
    expect(memberPhaseOf({ ...finished, limit: { resetsAt: null } })).toBe('finished')
    const fleet = gameFleetReportOf({
      lead: { ...DEFAULT_GAME_LEAD, cap: 3 },
      agents: [
        member({ paneKey: 'w', displayName: 'CIN-2 Busy' }),
        limited,
        member({ paneKey: 'q', displayName: 'CIN-4 Asks', state: 'waiting' })
      ]
    })
    expect(fleet.rows.map((row) => [row.ticket, row.phase])).toEqual([
      ['CIN-4', 'needs-you'],
      ['CIN-5', 'limited'],
      ['CIN-2', 'working']
    ])
    expect(fleet.counts.limited).toBe(1)
    expect(fleet.free).toBe(0)
    expect(fleet.rows[1]).toEqual(
      expect.objectContaining({
        limitedUntil: new Date(RESET).toISOString(),
        next: 'game move CIN-5, or wait for the reset'
      })
    )
  })

  // Why (ORCA-907): only someone at the machine can log an account back in.
  it('puts a member whose account logged out in needs-you, with how to get it back', () => {
    const loggedOut = member({
      paneKey: 'o',
      displayName: 'CIN-6 Out',
      state: 'idle',
      account: { provider: 'claude', id: 'acct_ana', email: 'ana@example.com' },
      limit: { resetsAt: null, loggedOut: true }
    })
    expect(memberPhaseOf(loggedOut)).toBe('needs-you')
    const fleet = gameFleetReportOf({ lead: DEFAULT_GAME_LEAD, agents: [loggedOut] })
    expect(fleet.rows[0]).toEqual(
      expect.objectContaining({
        phase: 'needs-you',
        limitedUntil: null,
        next: 'log ana@example.com in again (/login in its pane), or game move CIN-6'
      })
    )
  })

  it('never pushes a limited member: a prompt cannot get past its limit', () => {
    expect(gamePushPlanOf({ lead: DEFAULT_GAME_LEAD, agents: [limited] })).toEqual([
      expect.objectContaining({
        action: 'leave',
        reason: 'limited by its account: game move CIN-5, or wait for the reset'
      })
    ])
  })
})

describe('gameFleetReportOf', () => {
  it('lists only members, sorted needs-you, working, idle, finished, with free slots from the cap', () => {
    const fleet = gameFleetReportOf({
      lead: { ...DEFAULT_GAME_LEAD, cap: 4 },
      agents: [
        finished,
        lead,
        member({ paneKey: 'i', displayName: 'CIN-3 Idle', state: 'done' }),
        member({ paneKey: 'w', displayName: 'CIN-2 Busy' }),
        member({ paneKey: 'q', displayName: 'CIN-4 Asks', state: 'waiting' })
      ]
    })

    expect(fleet.rows.map((row) => [row.ticket, row.phase])).toEqual([
      ['CIN-4', 'needs-you'],
      ['CIN-2', 'working'],
      ['CIN-3', 'idle'],
      ['CIN-9', 'finished']
    ])
    expect(fleet.counts).toEqual({
      'needs-you': 1,
      limited: 0,
      unknown: 0,
      working: 1,
      asleep: 0,
      idle: 1,
      finished: 1
    })
    expect({ cap: fleet.cap, running: fleet.running, free: fleet.free }).toEqual({
      cap: 4,
      running: 3,
      free: 1
    })
  })

  it('shows the PR, CI, ticket status, branch and what to do next', () => {
    const [row] = gameFleetReportOf({
      lead: DEFAULT_GAME_LEAD,
      agents: [
        member({
          state: 'done',
          review: review('open', 'failure'),
          workItem: ticket('CIN-1', 'in_progress'),
          worktree: { id: 'wt1', branch: 'cin-1', displayName: 'cin-1' }
        })
      ]
    }).rows

    expect(row).toEqual(
      expect.objectContaining({
        name: 'CIN-1 Cartelera',
        ticket: 'CIN-1',
        ticketStatus: 'In Progress',
        state: 'done',
        review: '#41 open',
        ci: 'failure',
        branch: 'cin-1',
        phase: 'idle',
        next: 'push: CI failing'
      })
    )
  })

  it('shows a member whose question the lead has not answered as waiting on you, how long, and the reply to give (ORCA-746 T6, ORCA-1154)', () => {
    vi.useFakeTimers({ now: Date.parse('2026-10-23T13:22:30Z'), toFake: ['Date'] })
    const [row] = gameFleetReportOf({
      lead: DEFAULT_GAME_LEAD,
      agents: [member({ state: 'working', workItem: ticket('CIN-1', 'in_progress') })],
      inboxes: [
        {
          key: 'lead',
          unread: 0,
          last: null,
          waiting: [
            { id: 'msg_9', from: 'CIN-1', subject: 'Which branch?', at: '2026-10-23 10:00:00' }
          ]
        }
      ]
    }).rows

    expect(row).toMatchObject({
      ticket: 'CIN-1',
      phase: 'working',
      next: 'waiting on you 3h22m: orchestration reply --id msg_9'
    })
    vi.useRealTimers()
  })

  it('keeps an orphaned member as still working, says what to do with it, and carries its last activity (ORCA-658)', () => {
    const rows = gameFleetReportOf({
      lead: DEFAULT_GAME_LEAD,
      agents: [
        member({ orphaned: true, lastActivityAt: '2026-10-22T12:00:00.000Z' }),
        member({ paneKey: 'p2', displayName: 'CIN-2 Combos', state: 'idle' })
      ]
    }).rows

    expect(rows).toEqual([
      expect.objectContaining({
        ticket: 'CIN-1',
        phase: 'working',
        orphaned: true,
        lastActivityAt: '2026-10-22T12:00:00.000Z',
        next: 'orphaned, still working: adopt its work or stop it'
      }),
      expect.objectContaining({ ticket: 'CIN-2', orphaned: false, lastActivityAt: null })
    ])
  })

  it('names the host a remote member runs on, and asks to check it while the host is silent (ORCA-824)', () => {
    const rows = gameFleetReportOf({
      lead: DEFAULT_GAME_LEAD,
      agents: [
        member({ remote: { host: 'imac', stateKnown: true } }),
        member({
          paneKey: 'remote:ctx_2',
          displayName: 'CIN-2 Combos',
          state: 'idle',
          remote: { host: 'imac', stateKnown: false }
        }),
        member({ paneKey: 'p3', displayName: 'CIN-3 Local' })
      ]
    }).rows

    expect(rows).toEqual([
      expect.objectContaining({
        ticket: 'CIN-2',
        host: 'imac',
        stateKnown: false,
        phase: 'unknown',
        next: 'imac does not answer: orca orchestration worker-show --dispatch ctx_2'
      }),
      expect.objectContaining({ ticket: 'CIN-1', host: 'imac', stateKnown: true }),
      expect.objectContaining({ ticket: 'CIN-3', host: null, stateKnown: true })
    ])
  })

  // Why: a closed terminal on an answering host read as a silent host (ORCA-854).
  it('asks to stop a member gone from an answering host, and leaves a finished one to its phase', () => {
    const rows = gameFleetReportOf({
      lead: DEFAULT_GAME_LEAD,
      agents: [
        member({
          paneKey: 'remote:ctx_2',
          displayName: 'CIN-2 Combos',
          state: 'idle',
          remote: { host: 'imac', stateKnown: true, gone: true }
        }),
        member({
          paneKey: 'remote:ctx_3',
          displayName: 'CIN-3 Snacks',
          state: 'done',
          remote: { host: 'imac', stateKnown: true, gone: true }
        })
      ]
    }).rows

    expect(rows).toEqual([
      expect.objectContaining({
        ticket: 'CIN-2',
        stateKnown: true,
        next: 'gone from imac: orca game rebind CIN-2 if it runs on in another terminal there, else orca game stop CIN-2'
      }),
      expect.objectContaining({ ticket: 'CIN-3', state: 'done', next: 'push' })
    ])
  })

  // Why: a found remote agent is listed, but no mail reaches it until the lead adopts it (ORCA-943).
  it('asks to adopt an agent found on a paired host', () => {
    const rows = gameFleetReportOf({
      lead: DEFAULT_GAME_LEAD,
      agents: [
        member({
          paneKey: 'remote-found:env_m1:tab-915:leaf-915',
          displayName: 'orca-915',
          state: 'idle',
          found: true,
          remote: { host: 'm1', environmentId: 'env_m1', stateKnown: true }
        })
      ]
    }).rows

    expect(rows).toEqual([
      expect.objectContaining({
        ticket: 'ORCA-915',
        next: expect.stringMatching(
          /^leftover on m1 \(idle, no lead\): orca game adopt ORCA-915 if its work goes on, else orca game stop ORCA-915 closes its pane there$/
        )
      })
    ])
  })

  it("flags an earlier lead's remote member whose ticket is done and counts it once as finished (ORCA-793)", () => {
    const fleet = gameFleetReportOf({
      lead: DEFAULT_GAME_LEAD,
      agents: [
        member({
          paneKey: 'remote:ctx_829',
          displayName: 'ORCA-829 versionCode',
          state: 'done',
          terminalHandle: 'term_5c58ff4d',
          launch: AUDIT_LAUNCH,
          remote: {
            host: 'imac',
            stateKnown: true,
            earlierLead: true,
            ticketDone: true
          }
        }),
        member({
          paneKey: 'remote:ctx_826',
          displayName: 'ORCA-826 stall',
          remote: { host: 'imac', stateKnown: true, earlierLead: true }
        })
      ]
    })

    expect(fleet.rows).toEqual([
      expect.objectContaining({
        ticket: 'ORCA-826',
        phase: 'working',
        earlierLead: true
      }),
      expect.objectContaining({
        ticket: 'ORCA-829',
        ticketStatus: 'done',
        phase: 'finished',
        earlierLead: true,
        next: 'left by an earlier lead, ticket done: orca game stop ORCA-829'
      })
    ])
    expect(fleet.running).toBe(1)
    const [swept] = gameSweepOf({
      agents: [
        member({
          paneKey: 'remote:ctx_829',
          displayName: 'ORCA-829',
          state: 'done',
          launch: AUDIT_LAUNCH,
          remote: { host: 'imac', stateKnown: true, ticketDone: true }
        })
      ]
    })
    expect(swept.pending).toEqual([])
  })

  it('names the agent and the managed account each member runs on', () => {
    const rows = gameFleetReportOf({
      lead: DEFAULT_GAME_LEAD,
      agents: [
        member({
          agentType: 'codex',
          account: { provider: 'codex', id: 'acct_bo', email: 'bo@example.com' }
        }),
        member({ paneKey: 'g', displayName: 'CIN-2', agentType: 'gemini' })
      ]
    }).rows

    expect(rows.map((row) => [row.agent, row.account])).toEqual([
      ['codex', 'bo@example.com'],
      ['gemini', null]
    ])
  })

  it('reads the ticket from the member name or branch when no ticket is linked', () => {
    const rows = gameFleetReportOf({
      lead: DEFAULT_GAME_LEAD,
      agents: [
        member({ displayName: 'cin-7 Pagos' }),
        member({
          displayName: 'worker',
          worktree: { id: 'w', branch: 'feat/cin-8-x', displayName: 'x' }
        }),
        member({ displayName: null })
      ]
    }).rows

    expect(rows.map((row) => row.ticket)).toEqual(['CIN-7', 'CIN-8', null])
  })

  // Why: three imac rows whose terminals were gone held 3 of 10 slots, so a new launch was refused.
  it('does not count a member gone from its host against the cap (ORCA-864)', () => {
    const fleet = gameFleetReportOf({
      lead: { ...DEFAULT_GAME_LEAD, cap: 2 },
      agents: [
        member({ paneKey: 'local' }),
        member({
          paneKey: 'remote:ctx_854',
          displayName: 'ORCA-854 relay',
          state: 'done',
          remote: { host: 'imac', stateKnown: true, gone: true }
        }),
        member({
          paneKey: 'remote:ctx_silent',
          displayName: 'ORCA-857 mail',
          remote: { host: 'imac', stateKnown: false }
        })
      ]
    })

    expect(fleet.rows.map((row) => row.ticket)).toEqual(['ORCA-857', 'CIN-1', 'ORCA-854'])
    expect({ running: fleet.running, free: fleet.free }).toEqual({ running: 2, free: 0 })
  })
})

describe('gameWavePlanOf', () => {
  const state = {
    lead: { ...DEFAULT_GAME_LEAD, cap: 3 },
    agents: [member({ displayName: 'CIN-1 Cartelera' }), finished],
    project: todo([
      { id: 'CIN-1', group: 'todo' },
      { id: 'CIN-2', group: 'in_progress' },
      { id: 'CIN-3', group: 'todo' },
      { id: 'CIN-4', group: 'todo' },
      { id: 'CIN-5', group: 'todo' },
      { id: 'CIN-6', group: 'review' }
    ])
  }

  it('fills the free slots from the To Do in list order, skipping held tickets', () => {
    expect(gameWavePlanOf(state, [])).toEqual({
      launch: ['CIN-3', 'CIN-4'],
      skipped: [
        { ticket: 'CIN-1', reason: 'already running' },
        { ticket: 'CIN-5', reason: 'cap' }
      ]
    })
  })

  it('launches the named tickets within the cap, refusing held ones and work already past In Progress', () => {
    expect(gameWavePlanOf(state, ['cin-1', 'CIN-6', 'CIN-77', 'cin-77', 'CIN-3', 'CIN-4'])).toEqual(
      {
        launch: ['CIN-77', 'CIN-3'],
        skipped: [
          { ticket: 'CIN-1', reason: 'already running' },
          { ticket: 'CIN-6', reason: 'not in To Do' },
          { ticket: 'CIN-4', reason: 'cap' }
        ]
      }
    )
  })

  it('launches a named ticket the lead already moved to In Progress', () => {
    expect(gameWavePlanOf(state, ['CIN-2']).launch).toEqual(['CIN-2'])
  })

  it('launches nothing without a To Do', () => {
    expect(gameWavePlanOf({ ...state, project: undefined }, [])).toEqual({
      launch: [],
      skipped: []
    })
  })
})

describe('gameSweepOf', () => {
  it('lists only finished members with what each still leaves behind', () => {
    const swept = gameSweepOf({
      lead: DEFAULT_GAME_LEAD,
      agents: [
        lead,
        member({ state: 'waiting' }),
        finished,
        member({
          paneKey: 'n',
          displayName: 'CIN-6',
          state: 'idle',
          review: review('merged'),
          terminalHandle: undefined
        })
      ]
    })

    expect(swept.map((entry) => [entry.row.ticket, entry.reason, entry.pending])).toEqual([
      [
        'CIN-9',
        'PR #41 merged, ticket QA; agent done',
        ['worktree cin-9 stays', 'ticket CIN-9 is QA, not done']
      ],
      [
        'CIN-6',
        'PR #41 merged; agent idle',
        ['no linked ticket to confirm', 'no terminal to close']
      ]
    ])
  })
})

describe('gamePushPlanOf', () => {
  it('pushes idle members with the project prompt and never touches waiting or working ones', () => {
    const plan = gamePushPlanOf({
      lead: { ...DEFAULT_GAME_LEAD, pushPrompt: 'Go on with {id} ({status})' },
      agents: [
        lead,
        finished,
        member({ paneKey: 'w', displayName: 'CIN-2 Busy' }),
        member({ paneKey: 'q', displayName: 'CIN-4 Asks', state: 'waiting' }),
        member({ paneKey: 'i', state: 'done', workItem: ticket('CIN-1', 'in_progress') }),
        member({ paneKey: 'x', displayName: 'CIN-5', state: 'idle', terminalHandle: undefined })
      ]
    })

    expect(
      plan.map((entry) => [entry.row.ticket, entry.action, entry.prompt ?? entry.reason])
    ).toEqual([
      ['CIN-4', 'needs-you', 'waiting on a question or dialog: the person or the lead answers it'],
      ['CIN-2', 'leave', 'working'],
      ['CIN-1', 'push', 'Go on with CIN-1 (In Progress)'],
      ['CIN-5', 'leave', 'no terminal to send to']
    ])
  })

  it('falls back to the default push prompt, its unknown values empty', () => {
    const [entry] = gamePushPlanOf({
      lead: DEFAULT_GAME_LEAD,
      agents: [member({ displayName: 'worker', state: 'done' })]
    })

    expect(entry?.prompt).toBe(
      'Continue  to the end on your own. Report to your lead when it is done or when only the person can decide.'
    )
  })
})

describe('gameStopTargetsOf', () => {
  const agents = [
    lead,
    member({ paneKey: 'a', displayName: 'CIN-1', terminalHandle: 'term_1' }),
    member({
      paneKey: 'b',
      displayName: 'CIN-2',
      terminalHandle: 'term_2',
      worktree: { id: 'wt2', branch: 'cin-2', displayName: 'cin-2' }
    }),
    member({ paneKey: 'c', displayName: 'CIN-3', review: review('merged') })
  ]

  it('takes every member, finished ones included, and never the lead', () => {
    const { targets, missing } = gameStopTargetsOf({ agents, lead: DEFAULT_GAME_LEAD }, 'all')

    expect(targets.map((target) => target.row.ticket)).toEqual(['CIN-1', 'CIN-2', 'CIN-3'])
    expect(targets[1]?.worktreeId).toBe('wt2')
    expect(missing).toEqual([])
  })

  it('takes only the named tickets and names the ones no member holds', () => {
    const { targets, missing } = gameStopTargetsOf({ agents, lead: DEFAULT_GAME_LEAD }, [
      'cin-2',
      'CIN-7'
    ])

    expect(targets.map((target) => target.row.ticket)).toEqual(['CIN-2'])
    expect(missing).toEqual(['CIN-7'])
  })
})

describe('ticketInText', () => {
  it('finds the ticket a task title or branch names, or none', () => {
    expect(ticketInText('CIN-12 Cartelera')).toBe('CIN-12')
    expect(ticketInText('Merlín · CIN-12 Cartelera')).toBe('CIN-12')
    expect(ticketInText('feat/cin-7-seats')).toBe('CIN-7')
    expect(ticketInText('Cartelera')).toBeNull()
    expect(ticketInText(undefined)).toBeNull()
  })
})

describe('paused members after a restart', () => {
  const paused = (ticketId: string) => ({
    ticket: ticketId,
    name: `Merlin · ${ticketId}`,
    agent: 'claude',
    account: 'ana@example.com',
    branch: ticketId.toLowerCase(),
    lastState: 'working',
    resumable: true,
    runId: 'run_1',
    since: '2026-10-20T10:00:00.000Z'
  })

  it('lists them apart and keeps their slots, so a wave cannot fill them twice', () => {
    const fleet = gameFleetReportOf({
      lead: { ...DEFAULT_GAME_LEAD, cap: 3 },
      agents: [member({ displayName: 'CIN-2 Busy' })],
      pausedMembers: [paused('CIN-7')]
    })
    expect(fleet.paused.map((one) => one.ticket)).toEqual(['CIN-7'])
    expect({ running: fleet.running, free: fleet.free }).toEqual({ running: 2, free: 1 })
  })

  it('frees the slot of a member whose worktree is gone, since nothing can run it (ORCA-832)', () => {
    const fleet = gameFleetReportOf({
      lead: { ...DEFAULT_GAME_LEAD, cap: 3 },
      agents: [],
      pausedMembers: [paused('CIN-7'), { ...paused('CIN-8'), worktreeGone: true }]
    })
    expect(fleet.paused.map((one) => one.ticket)).toEqual(['CIN-7', 'CIN-8'])
    expect({ running: fleet.running, free: fleet.free }).toEqual({ running: 1, free: 2 })
  })

  it('carries why the saved members could not be read', () => {
    expect(
      gameFleetReportOf({ lead: DEFAULT_GAME_LEAD, agents: [], pausedMembersError: 'damaged' })
        .pausedError
    ).toBe('damaged')
  })

  it('never relaunches a paused ticket in a wave', () => {
    const plan = gameWavePlanOf(
      {
        lead: { ...DEFAULT_GAME_LEAD, cap: 3 },
        agents: [],
        pausedMembers: [paused('CIN-1')],
        project: todo([
          { id: 'CIN-1', group: 'todo' },
          { id: 'CIN-3', group: 'todo' }
        ])
      },
      []
    )
    expect(plan).toEqual({ launch: ['CIN-3'], skipped: [{ ticket: 'CIN-1', reason: 'paused' }] })
  })
})

describe('members queued behind a running setup (ORCA-746)', () => {
  const queued = (ticketId: string, position: number) => ({
    ticket: ticketId,
    name: `Merlin · ${ticketId}`,
    position,
    waitingOn: 'Arthur · CIN-2'
  })

  it('lists them apart and keeps their slots', () => {
    const fleet = gameFleetReportOf({
      lead: { ...DEFAULT_GAME_LEAD, cap: 3 },
      agents: [member({ displayName: 'CIN-2 Busy' })],
      queuedMembers: [queued('CIN-7', 1)]
    })
    expect(fleet.queued.map((one) => one.ticket)).toEqual(['CIN-7'])
    expect({ running: fleet.running, free: fleet.free }).toEqual({ running: 2, free: 1 })
  })

  it('never launches a queued ticket again in a wave', () => {
    const plan = gameWavePlanOf(
      {
        lead: { ...DEFAULT_GAME_LEAD, cap: 3 },
        agents: [],
        queuedMembers: [queued('CIN-1', 1)],
        project: todo([
          { id: 'CIN-1', group: 'todo' },
          { id: 'CIN-3', group: 'todo' }
        ])
      },
      []
    )
    expect(plan).toEqual({ launch: ['CIN-3'], skipped: [{ ticket: 'CIN-1', reason: 'queued' }] })
  })
})

describe('per-host caps (ORCA-888)', () => {
  const remote = (paneKey: string, host: string, extra: Partial<GameAgent> = {}) =>
    member({
      paneKey,
      displayName: `${paneKey.toUpperCase()} on ${host}`,
      remote: { host, stateKnown: true },
      ...extra
    })
  const hosts = [
    { host: 'local', cap: 2, status: 'ok' as const },
    { host: 'imac', id: 'env-imac', cap: 3, status: 'ok' as const },
    { host: 'm1', id: 'env-m1', cap: 0, status: 'unreachable' as const }
  ]
  const state = {
    agents: [
      lead,
      member({ paneKey: 'a', displayName: 'CIN-1 a' }),
      remote('cin-2', 'imac'),
      remote('cin-3', 'imac'),
      remote('cin-4', 'imac', { state: 'done', review: review('merged') }),
      remote('cin-5', 'm1', { remote: { host: 'm1', stateKnown: false } })
    ],
    lead: { ...DEFAULT_GAME_LEAD, cap: 5 },
    hosts,
    pausedMembers: [
      {
        ticket: 'CIN-6',
        name: 'CIN-6 x',
        agent: 'claude',
        account: null,
        branch: 'cin-6',
        lastState: 'working',
        resumable: true,
        runId: 'run_1',
        since: '2026-10-20T10:00:00.000Z'
      }
    ]
  }

  it('counts running members per host; paused ones hold local slots', () => {
    const fleet = gameFleetReportOf(state)
    expect(fleet.hosts).toEqual([
      { ...hosts[0], running: 2, free: 0 },
      { ...hosts[1], running: 2, free: 1 },
      { ...hosts[2], running: 1, free: 0 }
    ])
    expect(fleet).toMatchObject({ cap: 5, running: 5, free: 0 })
  })

  it('the total free is the hosts’ free slots under the lead’s cap', () => {
    expect(gameFleetReportOf({ ...state, lead: { ...DEFAULT_GAME_LEAD, cap: 9 } }).free).toBe(1)
  })

  it('a wave launches on this Orca only, so it stops at local’s cap', () => {
    const plan = gameWavePlanOf(
      {
        ...state,
        lead: { ...DEFAULT_GAME_LEAD, cap: 9 },
        project: todo([{ id: 'CIN-7', group: 'todo' }])
      },
      []
    )
    expect(plan).toEqual({ launch: [], skipped: [{ ticket: 'CIN-7', reason: 'cap' }] })
  })

  it('a state without per-host caps keeps the one shared cap', () => {
    const fleet = gameFleetReportOf({ ...state, hosts: undefined })
    expect(fleet.hosts).toBeUndefined()
    expect(fleet).toMatchObject({ cap: 5, running: 5, free: 0 })
    expect(
      gameFleetReportOf({ ...state, hosts: undefined, lead: { ...DEFAULT_GAME_LEAD, cap: 9 } }).free
    ).toBe(4)
  })
})

describe('gameFleetRowOf model (ORCA-851)', () => {
  it('names the served model, and leaves who chose it empty without a router', () => {
    const row = gameFleetRowOf(
      member({ launch: { model: 'Sonnet 5.5', effort: 'medium', source: 'session' } })
    )
    expect(row.model).toBe('Sonnet 5.5 · medium')
    expect(row.modelBy).toBeNull()
  })

  it('says - for a member whose host sends no model', () => {
    expect(gameFleetRowOf(member({})).model).toBeNull()
  })
})

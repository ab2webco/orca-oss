import { describe, expect, it, vi } from 'vitest'
import { DEFAULT_GAME_REWARD_WEIGHTS } from '../../../../shared/orchestrator-game-reward-weights'
import type { GameOwnerQuestion } from '../../../../shared/orchestrator-game-owner-questions'
import type { OrchestratorGameState } from '../../../../shared/orchestrator-game-state'
import type { TeamCards } from '../../../../shared/team-panel-member-cards'
import { teamPanelModelOf } from './team-panel-model-of'

const teamCardsOf = vi.fn()
vi.mock('../../../../shared/team-panel-member-cards', () => ({
  teamCardsOf: (...args: unknown[]) => teamCardsOf(...args)
}))

const CARDS = {
  lead: { paneKey: 'lead' },
  members: [{ paneKey: 'm1', host: { kind: 'local' } }]
} as unknown as TeamCards

function question(overrides: Partial<GameOwnerQuestion>): GameOwnerQuestion {
  return {
    id: 'q',
    ticket: null,
    question: 'Merge now?',
    options: [],
    context: null,
    askedAt: '2026-11-06T00:00:00.000Z',
    answer: null,
    ...overrides
  }
}

const state = (overrides: Partial<OrchestratorGameState> = {}): OrchestratorGameState =>
  ({
    role: 'lead',
    agents: [],
    stopped: null,
    inboxes: [
      { key: 'lead', unread: 0, last: null, waiting: [{}, {}] },
      { key: 'ORCA-1', unread: 1, last: null, waiting: [] }
    ],
    ...overrides
  }) as unknown as OrchestratorGameState

const args = (overrides: Partial<Parameters<typeof teamPanelModelOf>[0]> = {}) => ({
  repoId: 'repo-1',
  projectName: 'orca-oss',
  state: state(),
  questions: [] as GameOwnerQuestion[] | null,
  ...overrides
})

describe('teamPanelModelOf', () => {
  it('marks the lead card unproven only when game.leads did (ORCA-1479)', () => {
    teamCardsOf.mockReturnValue(CARDS)

    expect(teamPanelModelOf(args({ leadUnproven: true }))?.lead).toEqual({
      paneKey: 'lead',
      unproven: true
    })
    expect(teamPanelModelOf(args())?.lead).toEqual({ paneKey: 'lead' })
  })

  // ORCA-1094 row 2: the level is the team's real character XP on the game's own curve.
  it('levels the project from its characters XP, and draws none when it could not be read', () => {
    teamCardsOf.mockReturnValue(CARDS)

    expect(teamPanelModelOf(args({ xp: 350 }))?.xp).toMatchObject({ level: 3, into: 50, need: 300 })
    expect(teamPanelModelOf(args({ xp: 0 }))?.xp).toMatchObject({ level: 1, into: 0, need: 100 })
    expect(teamPanelModelOf(args({ xp: null }))?.xp).toBeNull()
  })

  // ORCA-1264: the row plays a rise of the total, names it by the newest reward, and lists the weights.
  it('hands the row the total, the newest rewards and what each reward earns', () => {
    teamCardsOf.mockReturnValue(CARDS)
    const award = {
      id: 'ci-green:#41',
      kind: 'ci-green' as const,
      xp: 20,
      label: '#41 CI is green',
      at: 5
    }
    const leveled = state({
      teamXp: { total: 370, recent: [award] },
      rewardWeights: { ...DEFAULT_GAME_REWARD_WEIGHTS, 'ci-green': 30 }
    })

    expect(teamPanelModelOf(args({ state: leveled, xp: 370 }))?.xp).toEqual({
      level: 3,
      into: 70,
      need: 300,
      total: 370,
      recent: [{ id: 'ci-green:#41', label: '#41 CI is green', xp: 20 }],
      earns: { ...DEFAULT_GAME_REWARD_WEIGHTS, 'ci-green': 30 }
    })
    // An older host sends neither: the row still lists the baseline weights.
    expect(teamPanelModelOf(args({ xp: 350 }))?.xp).toMatchObject({
      recent: [],
      earns: DEFAULT_GAME_REWARD_WEIGHTS
    })
  })

  it('builds the cards with the tickets that have an open question for the user', () => {
    teamCardsOf.mockReturnValue(CARDS)
    const questions = [
      question({ id: 'a', ticket: 'orca-7' }),
      question({ id: 'b', ticket: 'ORCA-8', answer: { text: 'Yes', at: 'x' } as never })
    ]

    const model = teamPanelModelOf(args({ questions }))

    expect(teamCardsOf.mock.calls.at(-1)?.[1]).toEqual(new Set(['ORCA-7']))
    expect(model).toMatchObject({
      kind: 'team',
      repoId: 'repo-1',
      projectName: 'orca-oss',
      lead: CARDS.lead,
      members: CARDS.members
    })
  })

  it("carries the lead's actions for the dock, empty from a host that sends none", () => {
    teamCardsOf.mockReturnValue(CARDS)
    const actions = [{ id: 'lead:status', label: 'Status', command: 'status', prompt: 'How?' }]

    expect(teamPanelModelOf(args({ state: state({ actions }) }))?.actions).toMatchObject([
      { id: 'lead:status', orca: 'status', icon: 'pulse', send: 'How?' }
    ])
    expect(teamPanelModelOf(args())?.actions).toEqual([])
  })

  it("hands the lead the oldest open question's ticket, and none once all are answered", () => {
    teamCardsOf.mockReturnValue(CARDS)
    const questions = [
      question({ id: 'new', ticket: 'ORCA-9', askedAt: '2026-11-06T02:00:00.000Z' }),
      question({ id: 'old', ticket: 'ORCA-7', askedAt: '2026-11-06T01:00:00.000Z' }),
      question({
        id: 'done',
        ticket: 'ORCA-1',
        askedAt: '2026-11-06T00:00:00.000Z',
        answer: { text: 'Yes', at: 'x' } as never
      })
    ]
    teamPanelModelOf(args({ questions }))
    expect(teamCardsOf.mock.calls.at(-1)?.[2]).toEqual({ ticket: 'ORCA-7' })
    teamPanelModelOf(args({ questions: [questions[2]!] }))
    expect(teamCardsOf.mock.calls.at(-1)?.[2]).toBeNull()
  })

  it('is null when the state has no lead', () => {
    teamCardsOf.mockReturnValue(null)

    expect(teamPanelModelOf(args())).toBeNull()
  })

  // Why one thread: the lead's own inbox holds what waits on it, not a ticket's thread.
  it('counts the Inbox from the questions and the lead inboxes it was given', () => {
    teamCardsOf.mockReturnValue(CARDS)
    const questions = [
      question({ id: 'a' }),
      question({ id: 'b' }),
      question({ id: 'c', answer: { text: 'No', at: 'x' } as never })
    ]

    expect(teamPanelModelOf(args({ questions }))?.inbox).toEqual({
      kind: 'ready',
      value: { forYou: 2, waiting: 2, threads: 1, answered: 1 }
    })
  })

  it('says the Inbox is unavailable when the host could not list the questions', () => {
    teamCardsOf.mockReturnValue(CARDS)

    expect(teamPanelModelOf(args({ questions: null }))?.inbox).toEqual({ kind: 'unavailable' })
  })

  it('carries the project STOP and leaves out what game.state does not publish', () => {
    teamCardsOf.mockReturnValue(CARDS)

    const model = teamPanelModelOf(
      args({ state: state({ stopped: { since: '2026-11-06', by: 'lead' } }) })
    )

    expect(model).toMatchObject({
      stopped: { since: '2026-11-06', by: 'lead' },
      advisor: null,
      xp: null,
      arcade: null,
      metrics: { kind: 'unavailable' }
    })
  })

  it('counts the members a STOP leaves running, so the panel never calls them stopped (ORCA-1157)', () => {
    teamCardsOf.mockReturnValue(CARDS)

    const model = teamPanelModelOf(
      args({
        state: state({
          stopped: { since: '2026-10-17', by: 'lead' },
          agents: [
            { paneKey: 'a', isMember: true, isLeader: false, state: 'working' },
            { paneKey: 'b', isMember: true, isLeader: false, state: 'idle' }
          ] as never
        })
      })
    )

    expect(model?.stopped).toEqual({ since: '2026-10-17', by: 'lead', membersRunning: 1 })
  })

  it("fills Display's metrics from the host's published metrics", () => {
    teamCardsOf.mockReturnValue(CARDS)
    const metrics = {
      computedAt: 'x',
      timezone: 'UTC',
      mergedPerDay: [{ day: '2026-11-06', merged: 4 }],
      leadTime: { medianMs: 60_000, measured: 1 }
    }

    expect(teamPanelModelOf(args({ state: state({ metrics }) }))?.metrics).toMatchObject({
      kind: 'ready',
      value: { mergedPerDay: [{ day: '2026-11-06', merged: 4 }], leadTimeMedianMs: 60_000 }
    })
  })
  it("fills the Advisor from the lead's own Jev report, words as written", () => {
    teamCardsOf.mockReturnValue(CARDS)
    const model = teamPanelModelOf(
      args({
        state: state({
          agents: [
            { isLeader: false, advisor: { model: 'Haiku 5.5', effort: null, pinned: {} } },
            {
              isLeader: true,
              advisor: {
                model: 'Opus 5.5',
                effort: 'high',
                line: 'Reviewing the plan',
                pinned: { model: true, effort: false },
                previous: { model: 'Sonnet 5.5', effort: 'high' }
              }
            }
          ]
        } as unknown as Partial<OrchestratorGameState>)
      })
    )

    expect(model?.advisor).toEqual({
      model: 'Opus 5.5',
      effort: 'high',
      line: 'Reviewing the plan',
      pinned: { model: true, effort: false },
      previous: { model: 'Sonnet 5.5', effort: 'high' },
      calls: []
    })
  })

  it("leaves the Advisor empty when only a member's Jev reported, and on an older report", () => {
    teamCardsOf.mockReturnValue(CARDS)
    const only = (leadAdvisor: unknown): Parameters<typeof teamPanelModelOf>[0] =>
      args({
        state: state({
          agents: [
            { isLeader: false, advisor: { model: 'Haiku 5.5', effort: null, pinned: {} } },
            { isLeader: true, ...(leadAdvisor ? { advisor: leadAdvisor } : {}) }
          ]
        } as unknown as Partial<OrchestratorGameState>)
      })

    expect(teamPanelModelOf(only(null))?.advisor).toBeNull()
    expect(
      teamPanelModelOf(
        only({ model: 'Opus 5.5', effort: null, pinned: { model: false, effort: false } })
      )?.advisor
    ).toEqual({
      model: 'Opus 5.5',
      effort: null,
      line: null,
      pinned: { model: false, effort: false },
      previous: null,
      calls: []
    })
  })

  it('reads an older host with no project work or hosts as unavailable tabs', () => {
    teamCardsOf.mockReturnValue(CARDS)

    expect(teamPanelModelOf(args())).toMatchObject({
      prs: { kind: 'unavailable' },
      queue: { kind: 'unavailable' },
      machines: { kind: 'unavailable' }
    })
  })

  it('fills PRs and Machines from the same state', () => {
    teamCardsOf.mockReturnValue(CARDS)
    const reviews = {
      provider: 'github',
      total: 1,
      url: null,
      items: [{ id: '#7', title: 'Fix', url: 'https://example.test/7', status: 'success' }]
    }
    const model = teamPanelModelOf(
      args({
        state: state({
          project: { reviews, todo: null },
          hostCapacity: [{ host: 'm1', running: 1, status: 'unreachable' }]
        })
      })
    )

    expect(model?.prs).toMatchObject({ kind: 'ready', value: { rows: [{ label: '#7' }] } })
    expect(model?.machines).toMatchObject({
      kind: 'ready',
      value: [{ status: 'attention', running: 1 }]
    })
  })

  // Why: the host's copy lags a toggle by a poll and, on a paired host, is that host's settings.
  it("keeps the tabs the host's own panel settings hid; this window's settings decide", () => {
    teamCardsOf.mockReturnValue(CARDS)
    const panel = { tabs: { prs: false, queue: false, machines: false } }
    const model = teamPanelModelOf(
      args({ state: state({ panel } as unknown as Partial<OrchestratorGameState>) })
    )

    expect(model).toMatchObject({
      prs: { kind: 'unavailable' },
      queue: { kind: 'unavailable' },
      machines: { kind: 'unavailable' }
    })
  })

  it("notes the members that run in a folder lead's own folder (ORCA-1135)", () => {
    teamCardsOf.mockReturnValue({
      lead: { paneKey: 'lead', worktreeId: 'folder:ws-1' },
      members: [
        { paneKey: 'm1', worktreeId: 'folder:ws-1' },
        { paneKey: 'm2', worktreeId: 'repo::/elsewhere' }
      ]
    })

    expect(
      teamPanelModelOf(args({ isFolder: true }))?.members.map((one) => one.inFolder ?? false)
    ).toEqual([true, false])
    expect(teamPanelModelOf(args())?.members.map((one) => one.inFolder ?? false)).toEqual([
      false,
      false
    ])
  })

  // ORCA-1485: a dropped session still runs, so the panel lists it apart from the team.
  it('lists the sessions the lead dropped, and adds no field while there are none', () => {
    teamCardsOf.mockReturnValue(CARDS)
    const dropped = {
      paneKey: 'tab-5:one',
      displayName: 'ORCA-77',
      worktree: { id: 'wt-77', branch: 'refs/heads/fab/orca-77' },
      remote: { host: 'm1', environmentId: 'env-m1', stateKnown: true }
    }

    expect(
      teamPanelModelOf(args({ state: state({ droppedAgents: [dropped] as never }) }))?.dropped
    ).toEqual([
      {
        paneKey: 'tab-5:one',
        name: 'ORCA-77',
        ticket: 'ORCA-77',
        host: { kind: 'remote', name: 'm1', environmentId: 'env-m1', reachable: true },
        branch: 'fab/orca-77'
      }
    ])
    expect(teamPanelModelOf(args())).not.toHaveProperty('dropped')
    expect(teamPanelModelOf(args({ state: state({ droppedAgents: [] }) }))).not.toHaveProperty(
      'dropped'
    )
  })

  it('hides PRs in a folder workspace', () => {
    teamCardsOf.mockReturnValue(CARDS)

    expect(teamPanelModelOf(args({ isFolder: true }))?.prs).toBeNull()
  })

  // Why both: Pixel draws a built-in scene by id, else the plugin or file scene the host carried.
  it('carries the scene id and the scene definitions the host sends, for the live scene', () => {
    teamCardsOf.mockReturnValue(CARDS)
    const carried = { id: 'acme.space/orbit', pluginId: 'acme.space', definition: {} }
    const model = teamPanelModelOf(
      args({
        state: state({
          config: { scene: 'acme.space/orbit' },
          extensions: { scenes: [carried] }
        } as unknown as Partial<OrchestratorGameState>)
      })
    )

    expect(model?.scene).toEqual({ id: 'acme.space/orbit', extensions: [carried] })
  })

  it('reads an older host that sends no scene extensions as none, and no scene id as unknown', () => {
    teamCardsOf.mockReturnValue(CARDS)

    expect(teamPanelModelOf(args())?.scene).toEqual({ id: null, extensions: [] })
  })

  // ORCA-660: metrics are lead-only, so the scene's zone comes from the config every host publishes.
  it("carries the project's zone for the scene's day and night", () => {
    teamCardsOf.mockReturnValue(CARDS)
    const model = teamPanelModelOf(
      args({
        state: state({
          config: { scene: 'quest', timezone: 'Asia/Tokyo' }
        } as unknown as Partial<OrchestratorGameState>)
      })
    )

    expect(model?.scene).toEqual({ id: 'quest', extensions: [], timezone: 'Asia/Tokyo' })
  })

  it("carries the project's chosen scene theme for Pixel", () => {
    teamCardsOf.mockReturnValue(CARDS)
    const model = teamPanelModelOf(
      args({
        state: state({
          config: { scene: 'quest', sceneTheme: 'Frost' }
        } as unknown as Partial<OrchestratorGameState>)
      })
    )

    expect(model?.scene).toEqual({ id: 'quest', extensions: [], theme: 'Frost' })
  })

  it("carries the host's saved plays and the perfect merge that offers one", () => {
    teamCardsOf.mockReturnValue(CARDS)
    const withOffer = state({
      arcade: { credits: 2, offer: { provider: 'github', number: 923 } }
    })
    const kept = state({ arcade: { credits: 3, offer: null } })

    expect(teamPanelModelOf(args({ state: withOffer }))?.arcade).toEqual({
      credits: 2,
      offerLabel: '#923'
    })
    expect(teamPanelModelOf(args({ state: kept }))?.arcade).toEqual({
      credits: 3,
      offerLabel: null
    })
  })

  it("names a GitLab perfect merge in GitLab's form, !12", () => {
    teamCardsOf.mockReturnValue(CARDS)
    const gitlab = state({ arcade: { credits: 1, offer: { provider: 'gitlab', number: 12 } } })

    expect(teamPanelModelOf(args({ state: gitlab }))?.arcade).toEqual({
      credits: 1,
      offerLabel: '!12'
    })
  })

  it('reads a host older than the saved plays as no arcade', () => {
    teamCardsOf.mockReturnValue(CARDS)

    expect(teamPanelModelOf(args())?.arcade).toBeNull()
  })
})

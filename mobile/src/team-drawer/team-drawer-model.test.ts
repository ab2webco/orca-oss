import { describe, expect, it } from 'vitest'
import {
  formatLeadTime,
  leadOwnerQuestionsOf,
  teamAgeText,
  teamLeadViewOf,
  teamPeekOf,
  type TeamMemberRow
} from './team-drawer-model'

const member = (over: Record<string, unknown> = {}) => ({
  paneKey: 'tab-2:leaf',
  displayName: 'Cipher Wren',
  agentType: 'claude',
  state: 'working',
  toolName: null,
  isLeader: false,
  isMember: true,
  ...over
})

const leadState = (over: Record<string, unknown> = {}) => ({
  role: 'lead',
  lead: { autostart: false, cap: 4, agent: 'claude' },
  agents: [member()],
  ...over
})

const row = (over: Partial<TeamMemberRow> = {}): TeamMemberRow => ({
  key: 'k',
  name: 'n',
  ticket: null,
  title: null,
  state: 'working',
  needsYou: false,
  host: null,
  agent: null,
  model: null,
  pr: null,
  ticketStatus: null,
  live: null,
  since: null,
  phase: null,
  summary: null,
  terminal: null,
  account: null,
  limit: null,
  hold: null,
  ...over
})

describe('teamLeadViewOf', () => {
  it('is null unless the pane is the live lead of a project with a lead', () => {
    expect(teamLeadViewOf(null)).toBeNull()
    expect(teamLeadViewOf(leadState({ role: 'member' }))).toBeNull()
    expect(teamLeadViewOf(leadState({ role: undefined }))).toBeNull()
    expect(teamLeadViewOf(leadState({ lead: undefined }))).toBeNull()
    expect(teamLeadViewOf(leadState({ leadElsewhere: { handle: 'term_other' } }))).toBeNull()
    expect(teamLeadViewOf(leadState())).not.toBeNull()
  })

  it('lists only members, with ticket, PR, host and model', () => {
    const view = teamLeadViewOf(
      leadState({
        agents: [
          member({ paneKey: 'lead', isLeader: true, isMember: undefined }),
          member({
            workItem: {
              provider: 'plane',
              identifier: 'orca-952',
              title: 'Team drawer',
              url: 'u',
              status: 'In Progress',
              statusGroup: 'started'
            },
            review: {
              provider: 'github',
              number: 850,
              title: 't',
              url: 'https://pr',
              state: 'open',
              ci: 'pending'
            },
            remote: { host: 'iMac', stateKnown: true },
            launch: { model: 'opus', effort: null }
          })
        ]
      })
    )
    expect(view?.members).toEqual([
      {
        key: 'tab-2:leaf',
        name: 'Cipher Wren',
        ticket: 'ORCA-952',
        title: 'Team drawer',
        state: 'working',
        needsYou: false,
        host: 'iMac',
        agent: 'claude',
        model: 'opus',
        pr: {
          number: 850,
          url: 'https://pr',
          state: 'open',
          ci: 'pending',
          ciHistory: [],
          comments: null,
          gate: null
        },
        ticketStatus: 'In Progress',
        live: null,
        since: null,
        phase: 'pr',
        summary: null,
        terminal: null,
        account: null,
        limit: null,
        hold: null,
        ask: null,
        idleCi: null
      }
    ])
  })

  it('drops malformed agents and missing optional fields instead of failing', () => {
    const view = teamLeadViewOf(
      leadState({ agents: [42, { paneKey: 7 }, member({ review: 'bad', workItem: {} })] })
    )
    expect(view?.members).toHaveLength(1)
    expect(view?.members[0]).toMatchObject({ pr: null, ticket: null, ticketStatus: null })
  })

  it("keeps a paired-host member's terminal there only when its host names its key fingerprint", () => {
    const remote = (extra: Record<string, unknown>) =>
      teamLeadViewOf(
        leadState({
          agents: [
            member({
              terminalHandle: 'term-9',
              worktree: { id: 'w::/imac' },
              remote: { host: 'iMac', stateKnown: true, ...extra }
            })
          ]
        })
      )?.members[0]?.remoteTerminal

    expect(remote({ peerFingerprint: 'fp-imac' })).toEqual({
      peerFingerprint: 'fp-imac',
      handle: 'term-9',
      worktreeId: 'w::/imac'
    })
    // Why: a desktop older than ORCA-1673 sends no fingerprint, so the phone cannot find the host.
    expect(remote({})).toBeUndefined()
  })

  it('says what a remote member whose home Run completed still waits for, as the desktop fleet does', () => {
    const pr = (state: string) => ({
      provider: 'github',
      number: 41,
      title: 't',
      url: 'https://pr/41',
      state,
      ci: 'success'
    })
    const statusOf = (over: Record<string, unknown>, state: Record<string, unknown> = {}) =>
      teamLeadViewOf(
        leadState({
          agents: [member({ state: 'idle', remote: { host: 'iMac', ticketDone: true }, ...over })],
          ...state
        })
      )?.members[0].ticketStatus
    expect(statusOf({ review: pr('open') })).toBe('run done, PR #41 open')
    expect(
      statusOf(
        { review: pr('open') },
        { project: { queue: { entries: [{ url: 'https://pr/41' }] } } }
      )
    ).toBe('run done, PR #41 in the merge queue')
    expect(statusOf({})).toBe('run done, no PR')
    expect(statusOf({ review: pr('merged') })).toBe('done')
    expect(
      statusOf({ launch: { chosenBy: { by: 'lead', kind: 'audit', source: 'ticket' } } })
    ).toBe('done')
    expect(statusOf({ displayName: 'ORCA-12 audit' })).toBe('done')
    // An unknown kind falls back to the title, as the desktop's launch parser drops it.
    expect(
      statusOf({ displayName: 'ORCA-12 audit', launch: { chosenBy: { kind: 'bogus' } } })
    ).toBe('done')
    expect(statusOf({ remote: { host: 'iMac' }, review: pr('open') })).toBeNull()
  })

  it('takes the ticket from the member name before one is linked', () => {
    const view = teamLeadViewOf(leadState({ agents: [member({ displayName: 'ORCA-12 worker' })] }))
    expect(view?.members[0].ticket).toBe('ORCA-12')
  })

  it('names a member as its desktop card does, so its ticket shows once', () => {
    const view = teamLeadViewOf(
      leadState({
        agents: [
          member({ paneKey: 'tab-1:leaf', displayName: 'Lead', isLeader: true, isMember: false }),
          member({ displayName: 'Toadette · ORCA-1216' })
        ]
      })
    )
    expect(view?.members[0]).toMatchObject({ name: 'Toadette', ticket: 'ORCA-1216' })
  })

  it('sorts needs-you first: a ticket with an open question, then waiting, then working, idle, done', () => {
    const agents = [
      member({ paneKey: 'done', state: 'done' }),
      member({ paneKey: 'idle', state: 'idle' }),
      member({ paneKey: 'working', state: 'working' }),
      member({ paneKey: 'waiting', state: 'waiting' }),
      member({ paneKey: 'asked', state: 'working', displayName: 'ORCA-7' })
    ]
    const view = teamLeadViewOf(leadState({ agents }), new Set(['ORCA-7']))
    expect(view?.members.map((one) => [one.key, one.needsYou])).toEqual([
      ['asked', true],
      ['waiting', true],
      ['working', false],
      ['idle', false],
      ['done', false]
    ])
  })

  it('summarises metrics when the host sends them, and omits them otherwise', () => {
    expect(teamLeadViewOf(leadState())?.metrics).toBeNull()
    const view = teamLeadViewOf(
      leadState({
        metrics: {
          computedAt: 'x',
          timezone: 'UTC',
          mergedPerDay: [
            { day: '2026-11-01', merged: 3 },
            { day: '2026-11-02', merged: 2 }
          ],
          leadTime: { medianMs: 3_600_000, measured: 5 }
        }
      })
    )
    expect(view?.metrics).toEqual({
      latestDay: { day: '2026-11-02', merged: 2 },
      mergedInWindow: 5,
      windowDays: 2,
      leadTimeMedianMs: 3_600_000
    })
  })
})

describe('leadOwnerQuestionsOf', () => {
  const question = {
    id: 'q1',
    ticket: null,
    question: 'Ship?',
    options: [],
    context: null,
    askedAt: '2026-11-02T10:00:00.000Z',
    answer: null
  }

  it("returns the lead's own repo's questions and the worktree that answers them", () => {
    const projects = [
      { repoId: 'other', repoName: 'o', worktreeId: 'other::/a', questions: [question] },
      { repoId: 'repo1', repoName: 'r', worktreeId: 'repo1::/main', questions: [question] }
    ]
    expect(leadOwnerQuestionsOf(projects, 'repo1::/lead')).toEqual({
      worktreeId: 'repo1::/main',
      questions: [question]
    })
    expect(leadOwnerQuestionsOf(projects, 'none::/x')).toEqual({ worktreeId: null, questions: [] })
  })
})

describe('live card facts', () => {
  const one = (over: Record<string, unknown>, state: Record<string, unknown> = {}) =>
    teamLeadViewOf(leadState({ agents: [member(over)], ...state }))?.members[0]

  it('names the running tool with its input, and a running MCP link by its id', () => {
    expect(one({ toolName: 'Bash', toolInput: 'gh pr checks 924' })?.live).toBe(
      'Bash · gh pr checks 924'
    )
    expect(one({ toolName: 'mcp__plugin_engram_engram__mem_save' })?.live).toBe('engram: mem save')
    const activity = { name: 'Plane', id: 'ORCA-1', url: 'u', at: 1, running: true }
    expect(one({ toolName: 'Bash', activity })?.live).toBe('Plane · ORCA-1')
  })

  // Why: a worker's Bash line carries its dispatch capability, a bearer secret.
  it('redacts a dispatch capability from the tool input', () => {
    expect(one({ toolName: 'Bash', toolInput: 'orca send --cap dcap_Ab-9_x ok' })?.live).toBe(
      'Bash · orca send --cap [redacted] ok'
    )
  })

  it('shows no tool once the member stopped, or for the question tool', () => {
    expect(one({ state: 'idle', toolName: 'Bash' })?.live).toBeNull()
    expect(one({ state: 'waiting', toolName: 'AskUserQuestion' })?.live).toBeNull()
  })

  it("keeps when the state began, the account's quota and a limit or logout", () => {
    const row = one(
      {
        stateSince: 1_000,
        account: { provider: 'claude', id: 'a1', email: 'dev@example.com' },
        limit: { resetsAt: 9_000 }
      },
      { metrics: { claudeAccounts: [{ email: 'dev@example.com', sessionPercent: 37 }] } }
    )
    expect(row).toMatchObject({
      since: 1_000,
      account: { email: 'dev@example.com', usedPercent: 37 },
      limit: { resetsAt: 9_000, loggedOut: false }
    })
    expect(one({ limit: { resetsAt: null, loggedOut: true } })?.limit).toEqual({
      resetsAt: null,
      loggedOut: true
    })
    expect(one({ account: { email: 'x@y.z' } })?.account).toEqual({
      email: 'x@y.z',
      usedPercent: null,
      weeklyPercent: null
    })
  })

  it("reads the PR's CI per head and its comment threads", () => {
    const review = {
      number: 9,
      url: 'https://pr',
      state: 'open',
      ci: 'success',
      ciHistory: [{ headSha: 'a', ci: 'failure' }, { headSha: 'b', ci: 'success' }, { bad: true }],
      commentCount: 3
    }
    // Why the sha: it keys each head's dot, so a new push never reuses another head's row.
    expect(one({ review })?.pr).toMatchObject({
      ciHistory: [
        { headSha: 'a', ci: 'failure' },
        { headSha: 'b', ci: 'success' }
      ],
      comments: 3
    })
  })

  it("reads the lead's review gate on an open PR, and none it cannot trust (ORCA-1519)", () => {
    const review = (state: string, gate?: unknown) => ({
      number: 9,
      url: 'https://pr',
      state,
      ci: 'success',
      ...(gate === undefined ? {} : { gate })
    })
    expect(one({ review: review('open', 'findings') })?.pr?.gate).toBe('findings')
    expect(one({ review: review('draft', 'running') })?.pr?.gate).toBe('running')
    expect(one({ review: review('open') })?.pr?.gate).toBeNull()
    expect(one({ review: review('open', 'approved') })?.pr?.gate).toBeNull()
    expect(one({ review: review('merged', 'findings') })?.pr?.gate).toBeNull()
  })
})

describe('open card facts', () => {
  const one = (over: Record<string, unknown>, state: Record<string, unknown> = {}) =>
    teamLeadViewOf(leadState({ agents: [member(over)], ...state }))?.members[0]
  const review = (state: string) => ({ number: 9, url: 'https://pr', state, ci: 'none' })

  it('reads the phase as desktop does, only while active or finished', () => {
    expect(one({ toolName: 'Edit' })?.phase).toBe('code')
    expect(one({ review: review('open') })?.phase).toBe('pr')
    // Why none: a member waiting on a question is not planning (ORCA-1205).
    expect(one({ state: 'waiting' })?.phase).toBeNull()
    expect(one({ state: 'idle', review: review('merged') })?.phase).toBe('merge')
    expect(one({ state: 'idle' })?.phase).toBeNull()
  })

  it("takes the summary from its ticket's last mail", () => {
    const workItem = { identifier: 'ORCA-5', title: 't', status: 'In Progress' }
    const inboxes = [
      { key: 'ORCA-5', unread: 0, last: { at: 'x', from: 'ORCA-5', subject: 'PR up' }, waiting: [] }
    ]
    expect(one({ workItem }, { inboxes })?.summary).toBe('PR up')
    expect(one({ workItem })?.summary).toBeNull()
  })

  it('keeps the weekly quota beside the 5 h one', () => {
    const claudeAccounts = [{ email: 'dev@example.com', sessionPercent: 37, weeklyPercent: 61 }]
    expect(
      one({ account: { email: 'dev@example.com' } }, { metrics: { claudeAccounts } })?.account
    ).toEqual({ email: 'dev@example.com', usedPercent: 37, weeklyPercent: 61 })
  })

  it("names the tab to open a local member's terminal in, and none for a remote one", () => {
    expect(one({ worktree: { id: 'repo::/wt' }, terminalHandle: 'term_1' })?.terminal).toEqual({
      worktreeId: 'repo::/wt',
      tabId: 'tab-2',
      terminal: 'term_1'
    })
    // Why: game.state omits a local member's worktree when it is the lead's.
    expect(one({}, { worktree: { id: 'repo::/lead' } })?.terminal).toEqual({
      worktreeId: 'repo::/lead',
      tabId: 'tab-2',
      terminal: null
    })
    expect(one({ worktree: { id: 'repo::/wt' }, remote: { host: 'iMac' } })?.terminal).toBeNull()
  })

  it("follows the host's UI language, English when it sends none", () => {
    expect(teamLeadViewOf(leadState({ locale: 'es' }))?.locale).toBe('es')
    expect(teamLeadViewOf(leadState({ locale: 'xx' }))?.locale).toBe('en')
    expect(teamLeadViewOf(leadState())?.locale).toBe('en')
  })
})

describe('teamPeekOf', () => {
  it('counts who needs you first, then who works', () => {
    const view = (members: TeamMemberRow[]) => ({ members, metrics: null })
    expect(teamPeekOf(view([row({ state: 'waiting', needsYou: true })]), 0)).toEqual({
      tone: 'question',
      text: '1 needs you'
    })
    // Why: a waiting member on a ticket with an open question is one ask, not two.
    expect(
      teamPeekOf(view([row({ state: 'waiting', needsYou: true, ticket: 'ORCA-7' })]), 1, ['ORCA-7'])
    ).toEqual({ tone: 'question', text: '1 needs you' })
    expect(teamPeekOf(view([row({ state: 'waiting', needsYou: true })]), 2).text).toBe('3 need you')
    expect(teamPeekOf(view([row(), row(), row({ state: 'idle' })]), 0)).toEqual({
      tone: 'working',
      text: '2 working · 3 members'
    })
    expect(teamPeekOf(view([]), 0)).toEqual({ tone: 'idle', text: 'No members running' })
  })
})

describe('teamAgeText', () => {
  it("says now in the host's language", () => {
    expect(teamAgeText(1_000, 1_000, 'ahora')).toBe('ahora')
  })

  it('reads now, minutes, hours or days since a state began', () => {
    expect(teamAgeText(0, 30_000)).toBe('now')
    expect(teamAgeText(0, 10 * 60_000)).toBe('10 min')
    expect(teamAgeText(0, 13 * 3_600_000)).toBe('13 h')
    expect(teamAgeText(0, 75 * 3_600_000)).toBe('3 d')
  })
})

describe('formatLeadTime', () => {
  it('reads in minutes, hours or days', () => {
    expect(formatLeadTime(5 * 60_000)).toBe('5 min')
    expect(formatLeadTime(3.25 * 3_600_000)).toBe('3.3 h')
    expect(formatLeadTime(72 * 3_600_000)).toBe('3.0 d')
  })
})

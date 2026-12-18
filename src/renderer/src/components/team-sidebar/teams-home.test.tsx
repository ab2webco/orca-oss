// @vitest-environment happy-dom
// ORCA-1783: All teams shows every team on every host and every open question in one place, and
// writes to each lead on that lead's own host.

import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { GameOwnerQuestion } from '../../../../shared/orchestrator-game-owner-questions'
import type { GameOwnerQuestionHost } from '@/components/game-inbox/game-owner-questions-across-hosts'
import type { TeamSidebarLeadRow } from './team-sidebar-leads'

const APP = {
  runtimeEnvironments: [{ id: 'env-mini', name: 'mac-mini' }],
  agentStatusByPaneKey: {} as Record<string, { state: string }>
}
vi.mock('@/store', () => ({
  useAppStore: (select: (state: typeof APP) => unknown) => select(APP)
}))
vi.mock('@/components/dashboard/useNow', () => ({
  useNow: () => Date.parse('2026-12-16T12:00:00Z')
}))
const OPEN_TEAM: { members: { status: string }[] | null } = { members: null }
vi.mock('@/components/team-panel/use-team-panel-model', () => ({
  useTeamPanelModel: () => ({
    section: OPEN_TEAM.members
      ? { kind: 'ready', value: { kind: 'team', members: OPEN_TEAM.members } }
      : { kind: 'loading' }
  })
}))
// Why a renamed host: the user's name for this machine must win over the generic label.
vi.mock('@/lib/use-local-host-name', () => ({ useLocalHostName: () => 'Studio' }))

const QUESTION_HOSTS: { hosts: GameOwnerQuestionHost[] } = { hosts: [] }
vi.mock('@/components/game-inbox/game-inbox-app-state', () => ({
  useGameInboxAppState: (select: (state: typeof QUESTION_HOSTS) => unknown) =>
    select(QUESTION_HOSTS)
}))
const answerGameOwnerQuestion = vi.fn(async () => {})
vi.mock('@/components/game-inbox/game-owner-questions-client', () => ({
  answerGameOwnerQuestion: (...args: unknown[]) => answerGameOwnerQuestion(...(args as [])),
  gameInboxTargetOf: (hostId: string) =>
    hostId.startsWith('runtime:')
      ? { kind: 'environment', environmentId: hostId.slice('runtime:'.length) }
      : { kind: 'local' }
}))
vi.mock('@/components/game-inbox/game-owner-questions-signal', () => ({
  signalGameOwnerQuestionsChanged: vi.fn()
}))
const threadScopes: unknown[] = []
const post = vi.fn(async () => {})
vi.mock('@/components/game-inbox/useGameInboxThreads', () => ({
  useGameInboxThreads: (scope: unknown) => {
    threadScopes.push(scope)
    return {
      team: {
        posts: [
          {
            id: 'p1',
            at: '2026-12-16T11:50:00Z',
            author: { kind: 'lead' },
            ticket: null,
            kind: 'note',
            subject: 'Deploy is ready',
            body: '',
            waiting: false,
            replyTo: null,
            failure: null,
            prs: []
          },
          {
            id: 'p2',
            at: '2026-12-16T11:55:00Z',
            author: { kind: 'member', ticket: 'CIN-9' },
            ticket: 'CIN-9',
            kind: 'report',
            subject: 'Tests pass on CIN-9',
            body: '',
            waiting: false,
            replyTo: null,
            failure: null,
            prs: []
          }
        ]
      },
      post
    }
  }
}))

const LEADS: { rows: TeamSidebarLeadRow[]; reads: { hostId: string; state: string }[] } = {
  rows: [],
  reads: []
}
const refreshTeamSidebarLeads = vi.fn()
vi.mock('./use-team-sidebar-leads', () => ({
  useTeamSidebarLeads: () => LEADS.rows,
  useTeamLeadReads: () => LEADS.reads,
  refreshTeamSidebarLeads: () => refreshTeamSidebarLeads()
}))
vi.mock('./team-sidebar-host-label', () => ({
  useTeamSidebarHostLabel: () => (hostId: string) => (hostId === 'local' ? 'This Mac' : 'imac')
}))
const selectTeamSidebarLead = vi.fn()
vi.mock('./TeamSidebarLeads', () => ({
  selectTeamSidebarLead: (row: unknown) => selectTeamSidebarLead(row)
}))
const closeTeamsOverview = vi.fn()
vi.mock('./teams-home-open', () => ({ closeTeamsOverview: () => closeTeamsOverview() }))

import { TeamsHome } from './teams-home'
import { TooltipProvider } from '@/components/ui/tooltip'

function question(id: string, text: string, askedAt: string): GameOwnerQuestion {
  return { id, ticket: null, question: text, options: [], context: null, askedAt, answer: null }
}

function lead(
  key: string,
  projectName: string,
  hostId: string,
  hostLabel: string | null,
  team: TeamSidebarLeadRow['team']
): TeamSidebarLeadRow {
  return {
    key,
    hostId,
    handle: key,
    paneKey: null,
    worktreeId: `wt-${projectName}`,
    label: `${projectName} lead`,
    projectName,
    hostLabel,
    since: null,
    unproven: false,
    current: false,
    team
  } as TeamSidebarLeadRow
}

const ORCA = lead('orca', 'orca-oss', 'local', null, { members: 3, working: 1, waiting: 0 })
const CINECO = lead('cin', 'cineco', 'runtime:env-mini', 'mac-mini', {
  members: 1,
  working: 0,
  waiting: 0
})

function show(): void {
  render(
    <TooltipProvider>
      <TeamsHome />
    </TooltipProvider>
  )
}

beforeEach(() => {
  LEADS.rows = [ORCA, CINECO]
  LEADS.reads = [
    { hostId: 'local', state: 'ok' },
    { hostId: 'runtime:env-mini', state: 'ok' }
  ]
  QUESTION_HOSTS.hosts = [
    {
      environmentId: 'env-mini',
      status: 'ok',
      projects: [
        {
          repoId: 'r-cin',
          repoName: 'cineco',
          worktreeId: 'wt-cin-main',
          questions: [
            {
              ...question('oq_1', 'Deploy the new checkout tonight?', '2026-12-16T10:00:00Z'),
              options: ['Deploy tonight', 'Wait for Monday']
            }
          ]
        }
      ]
    }
  ]
  threadScopes.length = 0
  OPEN_TEAM.members = null
  for (const mock of [
    answerGameOwnerQuestion,
    post,
    refreshTeamSidebarLeads,
    selectTeamSidebarLead
  ]) {
    mock.mockClear()
  }
})
afterEach(cleanup)

describe('All teams', () => {
  it('counts every team, its members and hosts in the header', () => {
    show()
    const counts = document.querySelector('[data-teams-home-counts]') as HTMLElement
    expect(counts.textContent).toBe('2 teams4 members1 workingon 2 hosts')
  })

  it('counts the open project’s team from its own cards, not its host’s lagging registry', () => {
    LEADS.rows = [{ ...ORCA, current: true, team: { members: 0, working: 0, waiting: 0 } }, CINECO]
    OPEN_TEAM.members = [{ status: 'working' }, { status: 'attention' }, { status: 'idle' }]
    show()
    const card = document.querySelector('[data-teams-home-team="orca"]') as HTMLElement
    expect(card.textContent).toContain('3 members, 1 working, 1 waiting')
  })

  it('names the local team’s machine as the person renamed it, beside its lead and counts', () => {
    show()
    const card = document.querySelector('[data-teams-home-team="orca"]') as HTMLElement
    expect(card.textContent).toContain('Studio, 3 members, 1 working')
  })

  it('answers another host’s question here, through that host and that project', async () => {
    show()
    const asks = document.querySelector('[data-teams-home-asks="cineco"]') as HTMLElement
    expect(within(asks).getByText('cineco on mac-mini')).toBeTruthy()
    fireEvent.click(within(asks).getByRole('button', { name: 'Wait for Monday' }))
    await waitFor(() =>
      expect(answerGameOwnerQuestion).toHaveBeenCalledWith(
        { target: { kind: 'environment', environmentId: 'env-mini' }, worktreeId: 'wt-cin-main' },
        'oq_1',
        { option: 2 }
      )
    )
  })

  it('puts the team that waits on the person first and marks it', () => {
    show()
    const teams = [...document.querySelectorAll('[data-teams-home-team]')]
    expect(teams.map((one) => one.getAttribute('data-teams-home-team'))).toEqual(['cin', 'orca'])
    expect(teams[0]!.querySelector('[data-teams-home-team-asks="1"]')).toBeTruthy()
  })

  it('opens a team on its conversation with the lead, read and written on the lead’s host', async () => {
    show()
    const card = document.querySelector('[data-teams-home-team="cin"]') as HTMLElement
    fireEvent.click(within(card).getAllByRole('button')[0]!)
    expect(within(card).getByText('Deploy is ready')).toBeTruthy()
    // A member's report belongs to Bandeja; here only the person and the lead talk.
    expect(within(card).queryByText('Tests pass on CIN-9')).toBeNull()
    expect(threadScopes).toContainEqual({
      target: { kind: 'environment', environmentId: 'env-mini' },
      worktreeId: 'wt-cineco'
    })
    const box = within(card).getByRole('textbox', { name: 'Your message to the team' })
    fireEvent.change(box, { target: { value: 'Hold the deploy', selectionStart: 15 } })
    await act(async () => {
      fireEvent.keyDown(box, { key: 'Enter' })
    })
    await waitFor(() => expect(post).toHaveBeenCalledWith({ text: 'Hold the deploy' }))
    fireEvent.click(within(card).getByRole('button', { name: /Open the team/ }))
    expect(selectTeamSidebarLead).toHaveBeenCalledWith(CINECO)
  })

  it('says a host whose questions could not be read did not answer, never that nothing waits', () => {
    QUESTION_HOSTS.hosts = [{ environmentId: 'env-mini', status: 'unavailable', projects: [] }]
    show()
    expect(document.querySelector('[data-teams-home-unread]')!.textContent).toContain(
      'mac-mini did not answer'
    )
    expect(screen.getByText('No team on the hosts that answered is waiting on you.')).toBeTruthy()
    expect(screen.queryByText('No team is waiting on you.')).toBeNull()
  })

  it('says which host did not answer and checks it again', () => {
    LEADS.reads = [...LEADS.reads, { hostId: 'runtime:env-imac', state: 'failed' }]
    show()
    const line = document.querySelector('[data-teams-home-unread]') as HTMLElement
    expect(line.textContent).toContain('imac did not answer')
    fireEvent.click(within(line).getByRole('button', { name: /Check again/ }))
    expect(refreshTeamSidebarLeads).toHaveBeenCalledTimes(1)
  })

  it('shows the read in progress, then an empty state with no team and no question', () => {
    LEADS.rows = []
    LEADS.reads = [{ hostId: 'local', state: 'pending' }]
    QUESTION_HOSTS.hosts = []
    show()
    expect(document.querySelector('[data-team-skeleton]')).toBeTruthy()
    expect(document.querySelector('[data-teams-home-needs-you-empty]')).toBeTruthy()
    cleanup()
    LEADS.reads = [{ hostId: 'local', state: 'ok' }]
    show()
    expect(screen.getByText('No project runs a team on any host yet.')).toBeTruthy()
  })
})

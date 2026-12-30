// @vitest-environment happy-dom

import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { TeamSidebarLeadRow } from './team-sidebar-leads'
import { TeamSidebarBody } from './TeamSidebarBody'

// Why so many stubs: only the projects counted by the Working now line matter here; its rows, the
// project list and the store reads are real.
const LEAF = '00000000-0000-4000-8000-000000000001'
const now = Date.now()

type Agent = { tab: string; worktreeId: string }

/** Two projects, each with its lead and members working in their own workspaces (the demo's). */
const AGENTS: Agent[] = [
  { tab: 'tab-reservas-lead', worktreeId: 'w-reservas' },
  { tab: 'tab-ines', worktreeId: 'w-ines' },
  { tab: 'tab-tomas', worktreeId: 'w-tomas' },
  { tab: 'tab-pagos-lead', worktreeId: 'w-pagos' },
  { tab: 'tab-hugo', worktreeId: 'w-hugo' }
]

const worktree = (id: string, repoId: string) => ({ id, repoId, lastActivityAt: now - 1_000 })

const state: Record<string, unknown> = {
  activeWorktreeId: 'w-reservas',
  runtimeEnvironments: [],
  runtimeEnvironmentCatalogHydrated: true,
  pairedHostUnlinkedRepoIds: {},
  repos: [
    { id: 'r-reservas', displayName: 'app-reservas-demo', path: '/reservas' },
    { id: 'r-pagos', displayName: 'api-pagos-demo', path: '/pagos' }
  ],
  worktreesByRepo: {
    'r-reservas': ['w-reservas', 'w-ines', 'w-tomas'].map((id) => worktree(id, 'r-reservas')),
    'r-pagos': ['w-pagos', 'w-hugo'].map((id) => worktree(id, 'r-pagos'))
  },
  tabsByWorktree: Object.fromEntries(AGENTS.map((one) => [one.worktreeId, [{ id: one.tab }]])),
  agentStatusByPaneKey: new Map(
    AGENTS.map((one) => [
      `${one.tab}:${LEAF}`,
      {
        paneKey: `${one.tab}:${LEAF}`,
        state: 'working',
        prompt: '',
        worktreeId: one.worktreeId,
        updatedAt: now,
        stateStartedAt: now
      }
    ])
  )
}

const leadRow = (project: string, worktreeId: string, tab: string): TeamSidebarLeadRow => ({
  key: `local:${tab}`,
  hostId: 'local',
  handle: `term_${tab}`,
  paneKey: `${tab}:${LEAF}`,
  worktreeId,
  label: null,
  projectName: project,
  hostLabel: null,
  since: null,
  unproven: false,
  current: false,
  team: null,
  offline: false
})

const LEADS = [
  leadRow('app-reservas-demo', 'w-reservas', 'tab-reservas-lead'),
  leadRow('api-pagos-demo', 'w-pagos', 'tab-pagos-lead')
]
let openProject = 'app-reservas-demo'
/** What the Body hands its mocked parts, and what the open team holds, per test. */
const seen = vi.hoisted(() => ({
  agents: [] as { questionCount: number }[],
  leads: [] as { rows: { key: string }[] }[],
  labels: [] as { count: number }[],
  members: [] as unknown[],
  questions: [] as unknown[],
  extraLeads: [] as unknown[],
  teamLeadPaneKey: null as string | null
}))

vi.mock('@/store', () => ({
  useAppStore: (select: (s: unknown) => unknown) => select(state)
}))
vi.mock('@/components/dashboard/useNow', () => ({ useNow: () => now }))
vi.mock('./team-sidebar-host-label', () => ({
  useTeamSidebarLocalHostName: () => 'This Mac',
  useTeamSidebarHostLabel: () => (hostId: string) => hostId
}))
vi.mock('./use-team-sidebar-leads', () => ({
  useTeamSidebarLeads: () =>
    [...LEADS, ...(seen.extraLeads as TeamSidebarLeadRow[])].map((row) => ({
      ...row,
      current: row.projectName === openProject
    }))
}))
vi.mock('@/components/team-panel/use-team-panel-model', () => ({
  useTeamReadTarget: () => null,
  useTeamPanelModel: () => {
    const lead = LEADS.find((row) => row.projectName === openProject)!
    return {
      section: {
        kind: 'ready',
        value: {
          kind: 'team',
          projectName: openProject,
          lead: {
            paneKey: seen.teamLeadPaneKey ?? lead.paneKey,
            worktreeId: lead.worktreeId,
            name: 'Lead'
          },
          members: seen.members,
          stopped: false,
          machines: null
        }
      },
      retry: null
    }
  }
}))
vi.mock('@/components/team-panel/use-team-panel-look', () => ({
  useTeamPanelLook: () => 'classic'
}))
vi.mock('@/components/team-panel/team-panel-queue-section', () => ({
  teamQueueEntriesOf: () => []
}))
vi.mock('@/components/team-panel/use-start-team', () => ({ useStartTeam: () => null }))
vi.mock('@/components/team-panel/team-panel-read-error', () => ({
  TeamReadNoticeConnected: () => null
}))
vi.mock('@/components/team-scene/use-team-scene-style', () => ({ useTeamSceneStyle: () => null }))
vi.mock('./use-team-sidebar-questions', () => ({
  useTeamSidebarQuestions: () => ({ questions: seen.questions })
}))
vi.mock('./team-sidebar-follow', () => ({ selectTeamSidebarRow: vi.fn() }))
vi.mock('./team-sidebar-project-pick', () => ({ selectTeamSidebarProject: vi.fn() }))
vi.mock('./use-restore-team-selection', () => ({ useRestoreTeamSelection: () => {} }))
vi.mock('./TeamSidebarAddMenu', () => ({ TeamSidebarAddMenu: () => null }))
vi.mock('./TeamSidebarLeads', () => ({
  openTeamSidebarLead: vi.fn(),
  selectTeamSidebarLead: vi.fn(),
  TeamSidebarLeads: (props: { rows: { key: string }[] }) => {
    seen.leads.push(props)
    return null
  }
}))
vi.mock('./team-sidebar-lead-home', () => ({
  openLeadInbox: vi.fn(),
  openLeadTab: vi.fn(),
  useLeadHomeVisible: () => false,
  useTeamInboxVisible: () => false
}))
vi.mock('./team-sidebar-home-links', () => ({
  LINK: '',
  TeamSidebarNeedsYouLine: () => null,
  TeamSidebarQueueLink: () => null
}))
vi.mock('./team-sidebar-skeleton', () => ({ TeamSkeletonRows: () => null }))
vi.mock('./team-sidebar-solo', () => ({ TeamSidebarSolo: () => null }))
vi.mock('./team-sidebar-project-settings', () => ({ TeamSidebarProjectSettings: () => null }))
vi.mock('./agent-face-painter', () => ({
  AgentFacePainter: ({ children }: { children: unknown }) => children
}))
vi.mock('./team-sidebar-no-lead', () => ({ TeamSidebarNoLeadConnected: () => null }))
vi.mock('./team-sidebar-sections', () => ({
  TeamSidebarAgents: (props: { questionCount: number }) => {
    seen.agents.push(props)
    return null
  },
  TeamSidebarSectionLabel: (props: { count: number }) => {
    seen.labels.push(props)
    return null
  },
  useGoToLeadShortcut: () => []
}))
vi.mock('./agent-home-lead-status', () => ({ leadHomeStatusOf: () => ({ text: '' }) }))
vi.mock('./use-team-sidebar-team-open', () => ({
  useTeamSidebarTeamOpen: () => ({ open: true, toggle: () => {} })
}))
vi.mock('./team-sidebar-projects', () => ({ TeamSidebarProjectsSection: () => null }))
vi.mock('./team-sidebar-agent-tabs', () => ({ TeamSidebarAgentTabs: () => null }))

afterEach(() => {
  cleanup()
  seen.agents = []
  seen.leads = []
  seen.labels = []
  seen.members = []
  seen.questions = []
  seen.extraLeads = []
  seen.teamLeadPaneKey = null
})

describe('the Working now line over every team', () => {
  it.each([
    { open: 'app-reservas-demo', worktreeId: 'w-reservas' },
    { open: 'api-pagos-demo', worktreeId: 'w-pagos' }
  ])('counts every working agent, the open project $open included', ({ open, worktreeId }) => {
    openProject = open
    state.activeWorktreeId = worktreeId
    render(<TeamSidebarBody />)
    const line = document.querySelector('[data-team-sidebar-working-now]')
    expect(line?.getAttribute('data-team-sidebar-working-now')).toBe(String(AGENTS.length))
    expect(screen.getByText('5 working')).toBeTruthy()
  })
})

const question = (id: string, ticket: string) => ({
  id,
  ticket,
  question: 'Merge it?',
  options: [],
  context: null,
  askedAt: '2026-12-28T06:00:00.000Z',
  answer: null
})

// Why (ORCA-1783): one owner question on a member's ticket read "2 te necesitan" on the open team.
describe("the open team's needs-you count", () => {
  it('counts a question on a member waiting for it once, through the member, and others alone', () => {
    openProject = 'app-reservas-demo'
    state.activeWorktreeId = 'w-reservas'
    seen.members = [
      {
        paneKey: `tab-ines:${LEAF}`,
        host: { kind: 'local' },
        ticket: { identifier: 'ORCA-1', title: null, url: null, statusGroup: null },
        ask: { kind: 'inbox' },
        needsYou: true,
        status: 'attention'
      }
    ]
    seen.questions = [question('q-1', 'orca-1'), question('q-2', 'ORCA-9')]

    render(<TeamSidebarBody />)

    expect(seen.agents.at(-1)?.questionCount).toBe(1)
  })
})

// Why (ORCA-1783): a second lead of the open project on a paired host was listed nowhere.
describe('a second lead of the open project on another host', () => {
  it('stays in the Leads list and its count, beside the team block that draws the first', () => {
    openProject = 'app-reservas-demo'
    state.activeWorktreeId = 'w-reservas'
    seen.extraLeads = [
      {
        ...leadRow('app-reservas-demo', 'w-reservas-m1', 'tab-reservas-m1'),
        key: 'runtime:m1:tab-reservas-m1',
        hostId: 'runtime:m1'
      }
    ]

    render(<TeamSidebarBody />)

    expect(seen.leads.at(-1)?.rows.map((row) => row.key)).toEqual([
      'local:tab-pagos-lead',
      'runtime:m1:tab-reservas-m1'
    ])
    expect(seen.labels.at(-1)?.count).toBe(3)
  })

  // ORCA-1783, fourth review N4: with two and no match, both are listed, so the block adds none.
  it('counts each lead once when the team read names neither of the open project leads', () => {
    openProject = 'app-reservas-demo'
    state.activeWorktreeId = 'w-reservas'
    seen.teamLeadPaneKey = `tab-unmatched:${LEAF}`
    seen.extraLeads = [
      {
        ...leadRow('app-reservas-demo', 'w-reservas-m1', 'tab-reservas-m1'),
        key: 'runtime:m1:tab-reservas-m1',
        hostId: 'runtime:m1'
      }
    ]

    render(<TeamSidebarBody />)

    expect(seen.leads.at(-1)?.rows).toHaveLength(3)
    expect(seen.labels.at(-1)?.count).toBe(3)
  })
})

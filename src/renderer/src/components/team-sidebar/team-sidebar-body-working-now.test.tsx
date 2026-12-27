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
    LEADS.map((row) => ({ ...row, current: row.projectName === openProject }))
}))
vi.mock('@/components/team-panel/use-team-panel-model', () => ({
  useTeamPanelModel: () => {
    const lead = LEADS.find((row) => row.projectName === openProject)!
    return {
      section: {
        kind: 'ready',
        value: {
          kind: 'team',
          projectName: openProject,
          lead: { paneKey: lead.paneKey, worktreeId: lead.worktreeId, name: 'Lead' },
          members: [],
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
  useTeamSidebarQuestions: () => ({ questions: [] })
}))
vi.mock('./team-sidebar-follow', () => ({ selectTeamSidebarRow: vi.fn() }))
vi.mock('./team-sidebar-project-pick', () => ({ selectTeamSidebarProject: vi.fn() }))
vi.mock('./use-restore-team-selection', () => ({ useRestoreTeamSelection: () => {} }))
vi.mock('./TeamSidebarAddMenu', () => ({ TeamSidebarAddMenu: () => null }))
vi.mock('./TeamSidebarLeads', () => ({
  openTeamSidebarLead: vi.fn(),
  selectTeamSidebarLead: vi.fn(),
  TeamSidebarLeads: () => null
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
  TeamSidebarAgents: () => null,
  TeamSidebarSectionLabel: () => null,
  useGoToLeadShortcut: () => []
}))
vi.mock('./agent-home-lead-status', () => ({ leadHomeStatusOf: () => ({ text: '' }) }))
vi.mock('./use-team-sidebar-team-open', () => ({
  useTeamSidebarTeamOpen: () => ({ open: true, toggle: () => {} })
}))
vi.mock('./team-sidebar-projects', () => ({ TeamSidebarProjectsSection: () => null }))
vi.mock('./team-sidebar-agent-tabs', () => ({ TeamSidebarAgentTabs: () => null }))

afterEach(cleanup)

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

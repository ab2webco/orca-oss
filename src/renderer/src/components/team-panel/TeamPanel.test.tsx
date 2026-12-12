// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type { OrchestratorGameLayer } from '../../../../shared/orchestrator-game-config'
import type {
  TeamLeadCard,
  TeamPanelGameModel,
  TeamPanelSoloModel
} from '../../../../shared/team-panel-model-types'
import { TooltipProvider } from '@/components/ui/tooltip'
import { useTeamPanelTabStore } from './team-panel-tab-store'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('@/i18n/i18n', () => ({
  translate: (_key: string, fallback: string) => fallback
}))
const settings = { pluginSystemEnabled: true }
const openSettingsTarget = vi.fn()
const store = { repos: [{ id: 'repo-1' }, { id: 'repo-2' }], activeRepoId: null as string | null }
vi.mock('@/store', () => ({
  useAppStore: (selector: (state: Record<string, unknown>) => unknown) =>
    selector({
      settings,
      repos: store.repos,
      agentStatusByPaneKey: new Map(),
      openSettingsTarget,
      openSettingsPage: vi.fn(),
      openTaskPage: vi.fn()
    })
}))
vi.mock('@/store/selectors', () => ({
  useActiveWorktree: () => (store.activeRepoId ? { repoId: store.activeRepoId } : null)
}))
// Why: the dock reads the lead pane from the store; its own tests cover it, these cover its wiring.
let dockOpenActions: ((repoId: string) => void) | null | undefined
vi.mock('./TeamActionDockConnected', () => ({
  TeamActionDockConnected: (props: { onOpenActions: ((repoId: string) => void) | null }) => {
    dockOpenActions = props.onOpenActions
    return null
  }
}))
let global: OrchestratorGameLayer | undefined
vi.mock('./team-panel-setting-layers', () => ({
  useTeamPanelSettingLayers: () => ({ global, project: undefined, local: undefined })
}))

const lead: TeamLeadCard = {
  paneKey: 'pane-lead',
  terminalHandle: null,
  worktreeId: null,
  host: { kind: 'local' },
  name: 'Lead',
  agentType: 'claude',
  status: 'working',
  condition: 'working',
  since: null,
  liveAction: null,
  model: null,
  account: null,
  characterKey: null,
  branch: null,
  ownerAsk: null
}

const team: TeamPanelGameModel = {
  kind: 'team',
  todo: [],
  repoId: 'repo-1',
  projectName: 'orca-oss',
  lead,
  advisor: {
    model: 'Opus 5.5',
    effort: null,
    pinned: { model: false, effort: false },
    line: 'Approved',
    previous: null,
    calls: []
  },
  members: [],
  metrics: { kind: 'unavailable' },
  xp: null,
  arcade: null,
  stopped: null,
  scene: { id: null, extensions: [] },
  inbox: { kind: 'ready', value: { forYou: 0, waiting: 0, threads: 0, answered: 0 } },
  prs: { kind: 'ready', value: { rows: [], total: 0, listUrl: null, listAction: null } },
  queue: { kind: 'ready', value: [] },
  machines: { kind: 'ready', value: [] },
  actions: []
}
const solo: TeamPanelSoloModel = {
  kind: 'solo',
  selectedPaneKey: null,
  rows: [],
  inbox: { kind: 'loading' },
  prs: null,
  queue: null,
  machines: null
}
let model: TeamPanelGameModel | TeamPanelSoloModel = team
vi.mock('./use-team-panel-model', () => ({
  useTeamPanelModel: () => ({ section: { kind: 'ready', value: model }, retry: null }),
  refreshTeamPanelModel: vi.fn(),
  useTeamLeadHandle: () => null
}))

const { default: TeamPanel } = await import('./TeamPanel')

const roots: ReturnType<typeof createRoot>[] = []
afterEach(async () => {
  await act(async () => {
    for (const root of roots.splice(0)) {
      root.unmount()
    }
  })
  document.body.innerHTML = ''
  useTeamPanelTabStore.setState({ selected: null })
  settings.pluginSystemEnabled = true
  model = team
  store.activeRepoId = null
  openSettingsTarget.mockClear()
})

async function render(panel: OrchestratorGameLayer['panel']): Promise<HTMLElement> {
  global = { panel: { look: 'plain', ...panel } }
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  roots.push(root)
  await act(async () =>
    root.render(
      <TooltipProvider>
        <TeamPanel />
      </TooltipProvider>
    )
  )
  return container
}

const tabs = (container: HTMLElement): string[] =>
  [...container.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent ?? '')

describe('TeamPanel settings', () => {
  it('draws the tabs and the Advisor row the settings leave on', async () => {
    const container = await render({})

    // Why no Queue: V30 draws the merge queue at the top of PRs.
    expect(tabs(container)).toEqual(['Team', 'Inbox', 'PRs', 'Machines'])
    expect(container.querySelector('[data-team-card="advisor"]')).not.toBeNull()
  })

  it('hides the PRs and Machines tabs turned off, and the selected one falls back', async () => {
    useTeamPanelTabStore.setState({ selected: 'machines' })
    const container = await render({ tabs: { prs: false, machines: false } })

    expect(tabs(container)).toEqual(['Team', 'Inbox'])
    expect(container.querySelector('[role="tab"][aria-selected="true"]')?.textContent).toBe('Team')
  })

  it('drops the Advisor row when Advisor is off', async () => {
    const container = await render({ advisor: false })

    expect(container.querySelector('[data-team-card="advisor"]')).toBeNull()
  })

  it('drops the Advisor row while the plugin system is off', async () => {
    settings.pluginSystemEnabled = false
    const container = await render({})

    expect(container.querySelector('[data-team-card="advisor"]')).toBeNull()
  })
})

describe('TeamPanel gear', () => {
  const gearTarget = async (): Promise<unknown> => {
    const container = await render({})
    const gear = container.querySelector<HTMLButtonElement>('button[aria-label$="settings"]')
    await act(async () => gear?.click())
    return openSettingsTarget.mock.calls[0]?.[0]
  }

  it("opens the active worktree's project with no team", async () => {
    model = solo
    store.activeRepoId = 'repo-2'
    expect(await gearTarget()).toMatchObject({ pane: 'repo', repoId: 'repo-2' })
  })

  it('opens the global settings for a stale worktree id or a folder workspace', async () => {
    model = solo
    store.activeRepoId = 'repo-gone'
    expect(await gearTarget()).toMatchObject({ pane: 'agents', repoId: null })
  })

  it("opens the global settings for a folder workspace's team", async () => {
    model = { ...team, repoId: 'folder-workspace:group-1' }
    expect(await gearTarget()).toMatchObject({ pane: 'agents', repoId: null })
  })
})

describe('TeamPanel action dock', () => {
  it("opens the project's game actions from a git worktree's team", async () => {
    await render({})
    dockOpenActions?.('repo-1')
    expect(openSettingsTarget).toHaveBeenCalledWith({
      pane: 'repo',
      repoId: 'repo-1',
      sectionId: 'repo-repo-1-game-actions'
    })
  })

  // ORCA-1348: the menu sent a folder team to {pane:'repo', repoId:'folder-workspace:…'}, which no pane draws.
  it("gives a folder workspace's team no settings link, so its menu says why", async () => {
    model = { ...team, repoId: 'folder-workspace:group-1' }
    dockOpenActions = undefined
    await render({})
    expect(dockOpenActions).toBeNull()
  })
})

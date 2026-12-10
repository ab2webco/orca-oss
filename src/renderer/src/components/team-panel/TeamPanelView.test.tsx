// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import type {
  TeamActivityRow,
  TeamLeadCard,
  TeamPanelGameModel,
  TeamPanelSoloModel,
  TeamStatus
} from '../../../../shared/team-panel-model-types'
import { TooltipProvider } from '@/components/ui/tooltip'
import { TeamPanelView, teamPanelSettingsRepoId } from './TeamPanelView'
import { useTeamPanelTabStore } from './team-panel-tab-store'
import type { TeamPanelModelSource } from './use-team-panel-model'
import type { TeamPanelLook } from './use-team-panel-look'

vi.mock('@/i18n/i18n', () => ({
  translate: (_key: string, fallback: string, options?: Record<string, unknown>) =>
    fallback.replace(/\{\{(\w+)\}\}/g, (_, name: string) => String(options?.[name] ?? ''))
}))

const { refreshFresh } = vi.hoisted(() => ({ refreshFresh: vi.fn() }))
vi.mock('./use-team-panel-model', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  refreshTeamPanelModelFresh: refreshFresh
}))

const roots: ReturnType<typeof createRoot>[] = []

afterEach(async () => {
  await act(async () => {
    for (const root of roots.splice(0)) {
      root.unmount()
    }
  })
  document.body.innerHTML = ''
  useTeamPanelTabStore.setState({ selected: null, shown: null })
})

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

const game: TeamPanelGameModel = {
  kind: 'team',
  todo: [],
  repoId: 'repo-1',
  projectName: 'orca-oss',
  lead,
  advisor: null,
  members: [],
  metrics: { kind: 'loading' },
  xp: null,
  arcade: null,
  stopped: null,
  actions: [],
  scene: { id: null, extensions: [] },
  inbox: {
    kind: 'ready',
    value: { forYou: 2, waiting: 0, threads: 0, answered: 0 }
  },
  prs: { kind: 'error', message: 'rate limited' },
  queue: { kind: 'ready', value: [] },
  machines: null
}

const sessionRow = (status: TeamStatus): TeamActivityRow => ({
  ...lead,
  status,
  inTeam: false,
  repoName: 'orca-oss',
  worktreeName: 'main',
  isPrimary: false,
  prompt: null,
  ticket: null,
  pr: null,
  lastMessage: null,
  cacheExpiresAt: null,
  ports: [],
  note: null,
  subagentCount: 0,
  recentSteps: [],
  advisor: null
})

const solo: TeamPanelSoloModel = {
  kind: 'solo',
  selectedPaneKey: null,
  rows: [],
  inbox: { kind: 'loading' },
  prs: null,
  queue: null,
  machines: null
}

async function render(
  source: TeamPanelModelSource,
  onOpenSettings = vi.fn(),
  look: TeamPanelLook = 'plain',
  dock?: (model: TeamPanelGameModel) => React.ReactNode,
  activeRepoId: string | null = null
) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  roots.push(root)
  await act(async () => {
    root.render(
      <TooltipProvider>
        <TeamPanelView
          source={source}
          look={look}
          activeRepoId={activeRepoId}
          onOpenSettings={onOpenSettings}
          dock={dock}
        />
      </TooltipProvider>
    )
  })
  return { container, onOpenSettings }
}

const tabs = (container: HTMLElement): string[] =>
  [...container.querySelectorAll('[role="tab"]')].map((tab) => tab.textContent ?? '')
const selectedTab = (container: HTMLElement): string | null =>
  container.querySelector('[role="tab"][aria-selected="true"]')?.textContent ?? null
const panelText = (container: HTMLElement): string =>
  container.querySelector('[role="tabpanel"]')?.textContent ?? ''

describe('TeamPanelView', () => {
  it('names the project and lists the tabs the model shows, with the Inbox count', async () => {
    const { container } = await render({
      section: { kind: 'ready', value: game },
      retry: null
    })

    expect(container.querySelector('h2')?.textContent).toBe('orca-oss')
    expect(tabs(container)).toEqual(['Team', 'Inbox2', 'PRs'])
    expect(selectedTab(container)).toBe('Team')
  })

  it('switches tabs and draws each section state', async () => {
    const { container } = await render({
      section: { kind: 'ready', value: game },
      retry: null
    })
    const click = async (label: string): Promise<void> => {
      const tab = [...container.querySelectorAll<HTMLButtonElement>('[role="tab"]')].find(
        (node) => node.textContent === label
      )
      // Radix tabs activate on mousedown, as a pointer press does.
      await act(async () => {
        tab?.dispatchEvent(new MouseEvent('mousedown', { bubbles: true, button: 0 }))
      })
    }

    await click('PRs')
    expect(selectedTab(container)).toBe('PRs')
    expect(panelText(container)).toContain('Could not read pull requests')
    expect(panelText(container)).toContain('rate limited')

    // Why: the merge queue is part of PRs now, as V30 draws it, not a tab of its own.
    expect(tabs(container)).not.toContain('Queue')
  })

  // ORCA-1329 P6: V30's error says who failed, why, when it retries, and offers Retry now.
  it('offers Retry now on a failed PR list, held disabled until its fresh read lands', async () => {
    let land = (): void => {}
    refreshFresh.mockReset().mockImplementation(() => new Promise<void>((done) => (land = done)))
    useTeamPanelTabStore.setState({ selected: 'prs' })
    const { container } = await render({ section: { kind: 'ready', value: game }, retry: null })
    const button = (): HTMLButtonElement | null =>
      container.querySelector<HTMLButtonElement>('[data-team-retry-now]')

    expect(panelText(container)).toContain('Could not read pull requests')
    expect(button()?.textContent).toBe('Retry now')
    await act(async () => button()?.click())
    await act(async () => button()?.click())
    expect(refreshFresh).toHaveBeenCalledTimes(1)
    expect(button()?.disabled).toBe(true)
    await act(async () => land())
    expect(button()?.disabled).toBe(false)
  })

  it('names the provider the read named, and hides Retry now while its limit is spent', async () => {
    useTeamPanelTabStore.setState({ selected: 'prs' })
    const limited: TeamPanelGameModel = {
      ...game,
      prs: { kind: 'error', message: 'Limit, 12 min', provider: 'GitHub', limited: true }
    }
    const { container } = await render({ section: { kind: 'ready', value: limited }, retry: null })

    expect(panelText(container)).toContain('GitHub did not answer')
    expect(panelText(container)).toContain('Limit, 12 min')
    expect(container.querySelector('[data-team-retry-now]')).toBeNull()
  })

  it('falls back to the first tab when the stored one is hidden', async () => {
    useTeamPanelTabStore.setState({ selected: 'machines' })
    const { container } = await render({
      section: { kind: 'ready', value: game },
      retry: null
    })

    expect(selectedTab(container)).toBe('Team')
  })

  it('heads a session with no team as Your work and opens on Activity', async () => {
    const { container } = await render({
      section: { kind: 'ready', value: solo },
      retry: null
    })

    expect(container.querySelector('h2')?.textContent).toBe('Your work')
    expect(selectedTab(container)).toBe('Activity')
    expect(panelText(container)).toContain('No agents running')
  })

  // ORCA-1304, ORCA-1652: with no lead running, the panel offers to start one with real buttons,
  // never slash commands to type; a team never shows it.
  it('offers a project with no team buttons to start one, and a team never', async () => {
    const solo_ = await render({ section: { kind: 'ready', value: solo }, retry: null })
    const start = solo_.container.querySelector('[data-team-first-run]')
    expect(start).not.toBeNull()
    expect([...start!.querySelectorAll('button')].map((b) => b.textContent)).toEqual([
      'Start the lead',
      'Set up the project'
    ])
    expect(start!.textContent).not.toContain('/orca-game')
    const team_ = await render({ section: { kind: 'ready', value: game }, retry: null })
    expect(team_.container.querySelector('[data-team-first-run]')).toBeNull()
  })

  it('counts the sessions above the tabs on every tab, hidden with a single session', async () => {
    const twoSessions: TeamPanelSoloModel = {
      ...solo,
      rows: [sessionRow('attention'), sessionRow('attention')],
      inbox: { kind: 'ready', value: { forYou: 2, waiting: 0, threads: 0, answered: 0 } }
    }
    const { container: view } = await render({
      section: { kind: 'ready', value: twoSessions },
      retry: null
    })
    const count = (): Element | null => view.querySelector('[data-team-activity-count]')
    expect(count()?.textContent).toBe('2 need you0 working0 done')
    expect(
      count()!.compareDocumentPosition(view.querySelector('[role="tablist"]')!) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy()
    await act(async () => useTeamPanelTabStore.getState().select('inbox'))
    expect(useTeamPanelTabStore.getState().shown).toBe('inbox')
    expect(count()).not.toBeNull()

    const { container: one } = await render({
      section: { kind: 'ready', value: { ...solo, rows: [sessionRow('working')] } },
      retry: null
    })
    expect(one.querySelector('[data-team-activity-count]')).toBeNull()
  })

  it('publishes the tab it really shows, so a hidden stored tab reads as Activity', async () => {
    useTeamPanelTabStore.setState({ selected: 'prs' })
    await render({ section: { kind: 'ready', value: solo }, retry: null })
    expect(useTeamPanelTabStore.getState().shown).toBe('activity')
  })

  it('shows a busy skeleton while the model loads', async () => {
    const { container } = await render({
      section: { kind: 'loading' },
      retry: null
    })

    expect(container.querySelector('[aria-busy="true"]')).not.toBeNull()
    expect(container.querySelector('[role="tablist"]')).toBeNull()
  })

  // ORCA-1329 P4: once game.leads found a lead, V30 loads in its own layout, not as bare bars.
  it.each([
    ['game', true, true],
    ['display', true, false],
    ['plain', false, false]
  ] as const)(
    'loads a found team in the %s look as scene, header, tabs and lead skeletons',
    async (look, scene, face) => {
      const { container } = await render(
        { section: { kind: 'loading', team: true }, retry: null },
        vi.fn(),
        look
      )
      const order = [
        '[data-team-loading-scene]',
        'h2',
        '[data-team-loading-tabs]',
        '[data-team-loading-lead]'
      ]
        .map((selector) => container.querySelector(selector))
        .filter((node) => node !== null)

      expect(container.querySelector('[data-team-loading-scene]') !== null).toBe(scene)
      expect(order).toHaveLength(scene ? 4 : 3)
      order
        .slice(1)
        .forEach((node, index) =>
          expect(
            order[index]!.compareDocumentPosition(node!) & Node.DOCUMENT_POSITION_FOLLOWING
          ).toBeTruthy()
        )
      expect(container.querySelector('[data-team-loading-lead] .size-\\[38px\\]') !== null).toBe(
        face
      )
      expect(container.querySelector('[aria-busy="true"] h2, [aria-busy="true"] button')).toBeNull()
    }
  )

  // Review M3: before game.leads finds a lead the scope may have no team, so nothing team-shaped is drawn.
  it.each(['game', 'display', 'plain'] as const)(
    'loads the %s look as the header and rows, with no scene, tabs or lead card',
    async (look) => {
      const { container } = await render(
        { section: { kind: 'loading' }, retry: null },
        vi.fn(),
        look
      )
      const header = container.querySelector('h2')
      const busy = container.querySelector('[aria-busy="true"]')

      expect(header).not.toBeNull()
      expect(header!.compareDocumentPosition(busy!) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()
      expect(
        container.querySelector(
          '[data-team-loading-scene], [data-team-loading-tabs], [data-team-loading-lead]'
        )
      ).toBeNull()
      expect(container.querySelector('[aria-busy="true"] h2, [aria-busy="true"] button')).toBeNull()
    }
  )

  it('offers a retry when the model fails to load', async () => {
    const retry = vi.fn()
    const { container } = await render({
      section: { kind: 'error', message: "Error invoking remote method 'runtime:call': boom" },
      retry
    })
    const button = [...container.querySelectorAll('button')].find(
      (node) => node.textContent === 'Try again'
    )

    expect(container.textContent).toContain('Could not read the team')
    expect(container.textContent).toContain('Orca is not responding in this project. Try again.')
    expect(container.textContent).not.toContain('runtime:call')
    await act(async () => button?.click())
    expect(retry).toHaveBeenCalledTimes(1)
  })

  it('keeps the team on screen with the error and a retry when a later read fails', async () => {
    const retry = vi.fn()
    const { container } = await render({ section: { kind: 'ready', value: game }, retry })
    const button = [...container.querySelectorAll('button')].find(
      (node) => node.textContent === 'Try again'
    )

    expect(container.querySelector('[role="tablist"]')).not.toBeNull()
    expect(container.textContent).toContain('Could not read the team')
    await act(async () => button?.click())
    expect(retry).toHaveBeenCalledTimes(1)
  })

  // Why inside the tab: at the panel's foot the floating board button covers the text.
  it('draws the read error where V28 does, under the lead and before the members', async () => {
    const { container } = await render({ section: { kind: 'ready', value: game }, retry: vi.fn() })
    const text = panelText(container)

    expect(text.indexOf('Lead')).toBeGreaterThanOrEqual(0)
    expect(text.indexOf('Lead')).toBeLessThan(text.indexOf('Could not read the team'))
    expect(text.indexOf('Could not read the team')).toBeLessThan(text.indexOf('No agents yet'))
  })

  it('keeps the read error on the other tabs, which came from the same read', async () => {
    useTeamPanelTabStore.setState({ selected: 'inbox' })
    const { container } = await render({ section: { kind: 'ready', value: game }, retry: vi.fn() })

    expect(selectedTab(container)).toBe('Inbox2')
    expect(panelText(container)).toContain('Could not read the team')
  })

  // Why: one slow read while a paired host hangs is not news; the rows stay and a quiet line says so (ORCA-1199).
  it('keeps the team with a quiet updating line, no error and no retry, after a brief failed read', async () => {
    const { container } = await render({
      section: { kind: 'ready', value: game },
      retry: null,
      updating: true
    })
    const text = panelText(container)

    expect(container.querySelector('[role="tablist"]')).not.toBeNull()
    expect(text).not.toContain('Could not read the team')
    expect([...container.querySelectorAll('button')].map((node) => node.textContent)).not.toContain(
      'Try again'
    )
    expect(text.indexOf('Lead')).toBeLessThan(text.indexOf('Updating the team…'))
    expect(text.indexOf('Updating the team…')).toBeLessThan(text.indexOf('No agents yet'))
    expect(container.querySelector('[role="status"]')?.textContent).toBe('Updating the team…')
  })

  it('keeps the quiet updating line on the other tabs', async () => {
    useTeamPanelTabStore.setState({ selected: 'inbox' })
    const { container } = await render({
      section: { kind: 'ready', value: game },
      retry: null,
      updating: true
    })

    expect(panelText(container)).toContain('Updating the team…')
  })

  it('shows no read error while the team reads fine', async () => {
    const { container } = await render({ section: { kind: 'ready', value: game }, retry: null })

    expect(container.textContent).not.toContain('Could not read the team')
  })

  it('says so when this host cannot supply team data, with no invented rows', async () => {
    const { container } = await render({
      section: { kind: 'unavailable' },
      retry: null
    })

    expect(container.textContent).toContain('Team data is not available')
    expect(container.querySelector('[role="tablist"]')).toBeNull()
  })

  it('opens settings from the gear', async () => {
    const { container, onOpenSettings } = await render({
      section: { kind: 'ready', value: game },
      retry: null
    })
    const gear = container.querySelector<HTMLButtonElement>('button[aria-label="Project settings"]')

    await act(async () => gear?.click())
    expect(onOpenSettings).toHaveBeenCalledWith('repo-1')
  })

  it("opens the active worktree's project from the gear with no team", async () => {
    const { container, onOpenSettings } = await render(
      { section: { kind: 'ready', value: solo }, retry: null },
      vi.fn(),
      'plain',
      undefined,
      'repo-2'
    )
    const gear = container.querySelector<HTMLButtonElement>('button[aria-label="Project settings"]')

    await act(async () => gear?.click())
    expect(onOpenSettings).toHaveBeenCalledWith('repo-2')
  })

  it('opens the global Panel settings from the gear with no team and no project', async () => {
    const { container, onOpenSettings } = await render({
      section: { kind: 'ready', value: solo },
      retry: null
    })
    const gear = container.querySelector<HTMLButtonElement>('button[aria-label="Panel settings"]')

    await act(async () => gear?.click())
    expect(onOpenSettings).toHaveBeenCalledWith(null)
  })
})

describe('TeamPanelView scene area', () => {
  const scene = (container: HTMLElement): Element | null =>
    container.querySelector('[data-team-scene] canvas')

  it('draws the live scene in the Game look', async () => {
    const { container } = await render(
      { section: { kind: 'ready', value: game }, retry: null },
      vi.fn(),
      'game'
    )

    expect(scene(container)).not.toBeNull()
  })

  it('draws the metrics carousel instead of the scene in the Display look, and only with a team', async () => {
    const carousel = (container: HTMLElement): Element | null =>
      container.querySelector('[aria-roledescription="carousel"]')
    const display = await render(
      { section: { kind: 'ready', value: game }, retry: null },
      vi.fn(),
      'display'
    )
    expect(carousel(display.container)).not.toBeNull()
    expect(scene(display.container)).toBeNull()

    const plain = await render({ section: { kind: 'ready', value: game }, retry: null })
    expect(carousel(plain.container)).toBeNull()

    const noTeam = await render(
      { section: { kind: 'ready', value: solo }, retry: null },
      vi.fn(),
      'display'
    )
    expect(carousel(noTeam.container)).toBeNull()
  })

  // ORCA-1094 row 2: V28 draws the level under the project name, above the tabs, on every tab.
  it('heads the Game look with the level and XP under the project name', async () => {
    const leveled = { ...game, xp: { level: 3, into: 50, need: 300 } }
    const { container } = await render(
      { section: { kind: 'ready', value: leveled }, retry: null },
      vi.fn(),
      'game'
    )
    const row = container.querySelector('[data-team-xp]')
    expect(row?.textContent).toContain('Lv 3')
    expect(row?.textContent).toContain('250 XP to Lv 4')
    const tabList = container.querySelector('[role="tablist"]')!
    expect(row!.compareDocumentPosition(tabList) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy()

    const plain = await render({ section: { kind: 'ready', value: leveled }, retry: null })
    expect(plain.container.querySelector('[data-team-xp]')).toBeNull()
    // No characters list from the host, no level: nothing is drawn rather than a made-up figure.
    const unread = await render(
      { section: { kind: 'ready', value: game }, retry: null },
      vi.fn(),
      'game'
    )
    expect(unread.container.querySelector('[data-team-xp]')).toBeNull()
  })

  it('draws no scene in the Plain look or without a team', async () => {
    const plain = await render({ section: { kind: 'ready', value: game }, retry: null })
    expect(scene(plain.container)).toBeNull()

    const noTeam = await render(
      { section: { kind: 'ready', value: solo }, retry: null },
      vi.fn(),
      'game'
    )
    expect(scene(noTeam.container)).toBeNull()
  })
})

describe('the action dock', () => {
  it('sits under the tabs for a team, and is absent while loading or with no team', async () => {
    const dock = (model: TeamPanelGameModel) => <div data-testid="dock">{model.projectName}</div>
    const team = await render(
      { section: { kind: 'ready', value: game }, retry: null },
      vi.fn(),
      'plain',
      dock
    )
    const shown = team.container.querySelector('[data-testid="dock"]')
    expect(shown?.textContent).toBe('orca-oss')
    expect(shown?.previousElementSibling?.querySelector('[role="tablist"]')).not.toBeNull()

    for (const section of [{ kind: 'loading' as const }, { kind: 'ready' as const, value: solo }]) {
      const other = await render({ section, retry: null }, vi.fn(), 'plain', dock)
      expect(other.container.querySelector('[data-testid="dock"]')).toBeNull()
    }
  })
})

describe('teamPanelSettingsRepoId', () => {
  it("names the team's project, else the active worktree's, else none", () => {
    expect(teamPanelSettingsRepoId(game, 'repo-2')).toBe('repo-1')
    expect(teamPanelSettingsRepoId(solo, 'repo-2')).toBe('repo-2')
    expect(teamPanelSettingsRepoId(null, 'repo-2')).toBe('repo-2')
    expect(teamPanelSettingsRepoId(solo, null)).toBeNull()
    expect(teamPanelSettingsRepoId(null, null)).toBeNull()
  })

  it('falls back to the global settings for a project with no settings pane, team or not', () => {
    const folder = 'folder-workspace:group-1'
    const known = (repoId: string): boolean => repoId === 'repo-2'
    expect(teamPanelSettingsRepoId({ ...game, repoId: folder }, 'repo-2', known)).toBeNull()
    expect(teamPanelSettingsRepoId(solo, folder, known)).toBeNull()
    expect(teamPanelSettingsRepoId(solo, 'repo-2', known)).toBe('repo-2')
  })
})

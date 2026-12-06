// @vitest-environment happy-dom

import { act, useState } from 'react'
import { createRoot } from 'react-dom/client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { useAppStore } from '@/store'
import type { GlobalSettings } from '../../../../shared/global-settings-types'
import type { OrchestratorGameLayer } from '../../../../shared/orchestrator-game-config'
import { GamePanelSetting, ProjectGamePanelRows } from './OrchestratorGamePanelSetting'
import type { AdvisorPluginPresence } from './use-advisor-plugin-presence'

// Why never settles: the preview's art loads from assets happy-dom cannot decode.
vi.mock('../team-scene/team-scene-art-load', () => ({
  loadTeamSceneArt: vi.fn(() => new Promise(() => {}))
}))

type GameSettings = Pick<GlobalSettings, 'orchestratorGame' | 'orchestratorGameProjects'>

function render(element: React.JSX.Element): {
  container: HTMLDivElement
  unmount: () => void
} {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  act(() => root.render(element))
  return {
    container,
    unmount: () => {
      act(() => root.unmount())
      container.remove()
    }
  }
}

function press(container: HTMLElement, group: string, label: string): void {
  const target = Array.from(
    container.querySelectorAll<HTMLElement>(`[aria-label="${group}"] button`)
  ).find((entry) => entry.textContent?.trim() === label)
  expect(target, `${group} ${label}`).toBeTruthy()
  act(() => target?.dispatchEvent(new MouseEvent('click', { bubbles: true })))
}

function toggle(container: HTMLElement, label: string): void {
  const target = container.querySelector<HTMLElement>(`[role="switch"][aria-label="${label}"]`)
  expect(target, label).toBeTruthy()
  act(() => target?.dispatchEvent(new MouseEvent('click', { bubbles: true })))
}

const segments = (container: HTMLElement, group: string): string[] =>
  Array.from(container.querySelectorAll(`[aria-label="${group}"] [role="radio"]`)).map(
    (entry) => entry.textContent?.trim() ?? ''
  )

const selected = (container: HTMLElement, group: string): string | null | undefined =>
  container
    .querySelector(`[aria-label="${group}"] [role="radio"][aria-checked="true"]`)
    ?.textContent?.trim()

// Why parsed: Soft is no longer in the type, but a settings file can still say it.
const savedSoft = JSON.parse('{"panel":{"style":"soft"}}') as OrchestratorGameLayer

describe('GamePanelSetting', () => {
  it('offers only the scene styles something draws', () => {
    const view = render(<GamePanelSetting settings={{}} updateSettings={() => {}} />)

    expect(segments(view.container, 'Scene style')).toEqual(['Figures', 'Office', 'Pixel'])
    view.unmount()
  })

  // ORCA-1296: Figures and Office are Orca's own art whatever the scene.
  it('says a themed scene leaves Office as Orca draws it', () => {
    const view = render(
      <GamePanelSetting
        settings={{ orchestratorGame: { scene: 'vigilante', panel: { style: 'office' } } }}
        updateSettings={() => {}}
      />
    )

    expect(view.container.textContent).toContain(
      "Office always draws Orca's own art; this scene changes Pixel only."
    )
    view.unmount()
  })

  it('shows a saved soft as Pixel', () => {
    const view = render(
      <GamePanelSetting settings={{ orchestratorGame: savedSoft }} updateSettings={() => {}} />
    )

    expect(selected(view.container, 'Scene style')).toBe('Pixel')
    view.unmount()
  })

  it('is the global Panel section the gear targets, with look, style, PRs and Machines, no Queue', () => {
    const updates: Partial<GlobalSettings>[] = []
    const view = render(
      <GamePanelSetting
        settings={{ orchestratorGame: { scene: 'quest' } }}
        updateSettings={(next) => updates.push(next)}
      />
    )

    expect(view.container.querySelector('#agents-game-panel')).toBeTruthy()
    expect(view.container.textContent).toContain('Same data and actions in all three.')
    // ORCA-1203: the look is the Team panel's, apart from the terminal's Default view.
    expect(view.container.textContent).toContain(
      'The Team panel in the right sidebar; Default view sets the terminal panes.'
    )
    expect(view.container.textContent).not.toContain('Advisor')
    expect(view.container.textContent).not.toContain('Arcade')
    press(view.container, 'Scene style', 'Figures')
    expect(view.container.querySelector('[aria-label="Show Queue"]')).toBeNull()
    toggle(view.container, 'Show Machines')
    expect(updates).toEqual([
      { orchestratorGame: { scene: 'quest', panel: { style: 'figures' } } },
      {
        orchestratorGame: { scene: 'quest', panel: { tabs: { machines: false } } }
      }
    ])
    view.unmount()
  })

  it('hides the scene style outside the Game look', () => {
    const view = render(
      <GamePanelSetting
        settings={{ orchestratorGame: { panel: { look: 'plain' } } }}
        updateSettings={() => {}}
      />
    )

    expect(view.container.querySelector('[aria-label="Scene style"]')).toBeNull()
    view.unmount()
  })
})

describe('ProjectGamePanelRows', () => {
  const projectRows = (
    settings: GameSettings,
    projectLayer?: OrchestratorGameLayer,
    advisorPlugin: AdvisorPluginPresence = 'installed'
  ) => {
    const updates: Partial<GlobalSettings>[] = []
    const view = render(
      <ProjectGamePanelRows
        repoId="r1"
        settings={settings}
        projectLayer={projectLayer}
        advisorPlugin={advisorPlugin}
        updateSettings={(next) => updates.push(next)}
      />
    )
    return { ...view, updates }
  }

  it("stores this machine's choice for the repo, and picking the inherited value clears it", () => {
    const view = projectRows({
      orchestratorGameProjects: { r1: { panel: { advisor: false } } }
    })

    press(view.container, 'Panel look', 'Display')
    expect(selected(view.container, 'Advisor')).toBe('Off')
    press(view.container, 'Advisor', 'On')
    expect(view.updates).toEqual([
      {
        orchestratorGameProjects: {
          r1: { panel: { advisor: false, look: 'display' } }
        }
      },
      { orchestratorGameProjects: {} }
    ])
    view.unmount()
  })

  it('offers only the scene styles something draws, with the applied one selected', () => {
    const view = projectRows({})

    expect(selected(view.container, 'Scene style')).toBe('Pixel')
    expect(segments(view.container, 'Scene style')).toEqual(['Figures', 'Office', 'Pixel'])
    view.unmount()
  })

  it("shows a saved soft as this machine's Pixel, over a global Figures", () => {
    const view = projectRows({
      orchestratorGame: { panel: { style: 'figures' } },
      orchestratorGameProjects: { r1: savedSoft }
    })

    expect(selected(view.container, 'Scene style')).toBe('Pixel')
    expect(view.container.textContent).toContain('Pixel · this machine')
    view.unmount()
  })

  it("notes the project's themed scene only when it is not Quest", () => {
    const local = { orchestratorGameProjects: { r1: { panel: { style: 'figures' as const } } } }
    const vigilante = projectRows(local, { scene: 'vigilante' })
    expect(vigilante.container.textContent).toContain(
      "Figures always draws Orca's own art; this scene changes Pixel only."
    )
    vigilante.unmount()
    const quest = projectRows(local, { scene: 'quest' })
    expect(quest.container.textContent).not.toContain("always draws Orca's own art")
    quest.unmount()
  })

  it('says what each row resolves to and which layer set it', () => {
    const view = projectRows(
      { orchestratorGame: { panel: { tabs: { prs: false } } } },
      { panel: { look: 'game', style: 'office' } }
    )

    expect(view.container.textContent).toContain('Team panel: Game · from orca.yaml')
    expect(view.container.textContent).toContain('Office · from orca.yaml')
    expect(view.container.textContent).toContain('Off · global setting')
    expect(view.container.textContent).toContain('Row under the lead.')
    view.unmount()
  })

  it('shows the scene style and arcade only in the Game look', () => {
    const view = projectRows({}, { panel: { look: 'display' } })

    expect(view.container.querySelector('[aria-label="Scene style"]')).toBeNull()
    expect(view.container.querySelector('[aria-label="Arcade"]')).toBeNull()
    expect(view.container.querySelector('[aria-label="Advisor"]')).toBeTruthy()
    view.unmount()
  })

  it('hides the Advisor row only when the host says the plugin is missing', () => {
    const shown = (presence: AdvisorPluginPresence): boolean => {
      const view = projectRows({}, undefined, presence)
      const row = view.container.querySelector('[aria-label="Advisor"]') !== null
      view.unmount()
      return row
    }

    expect(shown('installed')).toBe(true)
    expect(shown('unknown')).toBe(true)
    expect(shown('missing')).toBe(false)
  })
})

describe('the panel style preview', () => {
  const drawn = (container: HTMLElement): string | undefined =>
    container.querySelector<HTMLElement>('[data-slot="game-panel-style-preview"]')?.dataset.style

  function Global(): React.JSX.Element {
    const [settings, setSettings] = useState<GameSettings>({
      orchestratorGame: { scene: 'quest', panel: { style: 'pixel' } }
    })
    return (
      <GamePanelSetting
        settings={settings}
        updateSettings={(next) => setSettings((now) => ({ ...now, ...next }))}
      />
    )
  }

  function Project(): React.JSX.Element {
    const [settings, setSettings] = useState<GameSettings>({ orchestratorGame: { scene: 'quest' } })
    return (
      <ProjectGamePanelRows
        repoId="r1"
        settings={settings}
        projectLayer={{ panel: { style: 'pixel' } }}
        advisorPlugin="installed"
        updateSettings={(next) => setSettings((now) => ({ ...now, ...next }))}
      />
    )
  }

  it('draws the chosen style and redraws when another is picked, globally and per project', () => {
    for (const element of [<Global key="global" />, <Project key="project" />]) {
      const view = render(element)

      expect(drawn(view.container)).toBe('pixel')
      press(view.container, 'Scene style', 'Office')
      expect(drawn(view.container)).toBe('office')
      press(view.container, 'Scene style', 'Figures')
      expect(drawn(view.container)).toBe('figures')
      view.unmount()
    }
  })

  it('draws no preview outside the Game look', () => {
    const view = render(
      <GamePanelSetting
        settings={{ orchestratorGame: { panel: { look: 'plain' } } }}
        updateSettings={() => {}}
      />
    )

    expect(drawn(view.container)).toBeUndefined()
    view.unmount()
  })
})

// ORCA-1182: colours stay global (owner, 2026-11-12), so both pages link to Appearance.
describe('the Status colors row', () => {
  const openSettingsTarget = vi.fn()
  const initial = useAppStore.getState().openSettingsTarget
  afterEach(() => {
    useAppStore.setState({ openSettingsTarget: initial })
    openSettingsTarget.mockReset()
  })

  const hidden: GameSettings = {
    orchestratorGame: { mode: 'off', show: false, panel: { look: 'plain' } }
  }

  it('opens Appearance at Status colors from the global and the project page, game hidden or not', () => {
    useAppStore.setState({ openSettingsTarget })
    const pages = [
      <GamePanelSetting key="global" settings={hidden} updateSettings={() => {}} />,
      <ProjectGamePanelRows
        key="project"
        repoId="r1"
        settings={hidden}
        projectLayer={undefined}
        advisorPlugin="installed"
        updateSettings={() => {}}
      />
    ]
    for (const page of pages) {
      const view = render(page)
      const button = Array.from(
        view.container.querySelectorAll<HTMLButtonElement>('[data-game-row="statusColors"] button')
      ).find((one) => one.textContent?.trim() === 'Change status colors')
      expect(button).toBeTruthy()
      act(() => button?.click())
      view.unmount()
    }
    expect(openSettingsTarget.mock.calls).toEqual([
      [{ pane: 'appearance', repoId: null, sectionId: 'appearance-status-colors' }],
      [{ pane: 'appearance', repoId: null, sectionId: 'appearance-status-colors' }]
    ])
  })
})

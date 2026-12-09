// @vitest-environment happy-dom

import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { GlobalSettings } from '../../../../shared/global-settings-types'
import type { OrchestratorGameLayer } from '../../../../shared/orchestrator-game-config'
import { usePluginPanelsStore } from '../../store/plugin-panels'
import { ProjectOrchestratorGameSetting } from './OrchestratorGameSetting'

// Why never settles: the panel preview's art loads from assets happy-dom cannot decode.
vi.mock('../team-scene/team-scene-art-load', () => ({
  loadTeamSceneArt: vi.fn(() => new Promise(() => {}))
}))

vi.mock('../ui/select', () => ({
  Select: ({
    value,
    onValueChange,
    children
  }: {
    value: string
    onValueChange: (value: string) => void
    children: React.ReactNode
  }) => (
    <select value={value} onChange={(event) => onValueChange(event.currentTarget.value)}>
      {children}
    </select>
  ),
  SelectTrigger: () => null,
  SelectValue: () => null,
  SelectSeparator: () => null,
  SelectContent: ({ children }: { children: React.ReactNode }) => <>{children}</>,
  SelectItem: ({
    value,
    disabled,
    children
  }: {
    value: string
    disabled?: boolean
    children: React.ReactNode
  }) => (
    <option value={value} disabled={disabled}>
      {children}
    </option>
  )
}))

beforeEach(() => {
  usePluginPanelsStore.setState({ plugins: [], fetchStatus: 'ready' })
  Object.assign(window, {
    api: {
      fs: {
        readDir: async () => [],
        readFile: async () => {
          throw new Error('ENOENT')
        }
      }
    }
  })
})

type GameSettings = Pick<GlobalSettings, 'orchestratorGame' | 'orchestratorGameProjects'>

function renderProject(settings: GameSettings, projectLayer?: OrchestratorGameLayer) {
  const updates: Partial<GlobalSettings>[] = []
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  act(() => {
    root.render(
      <ProjectOrchestratorGameSetting
        repo={{ id: 'repo1', path: '/repo', connectionId: null }}
        settings={settings}
        projectLayer={projectLayer}
        updateSettings={(update) => updates.push(update)}
      />
    )
  })
  const themeSelect = (): HTMLSelectElement | undefined =>
    Array.from(container.querySelectorAll('select')).find((one) =>
      Array.from(one.options).some((option) => option.value === 'rotation')
    )
  const choose = (value: string): void => {
    const select = themeSelect()!
    act(() => {
      select.value = value
      select.dispatchEvent(new Event('change', { bubbles: true }))
    })
  }
  const unmount = (): void => {
    act(() => root.unmount())
    container.remove()
  }
  return { container, updates, themeSelect, choose, unmount }
}

const optionsOf = (select: HTMLSelectElement): [string, string, boolean][] =>
  Array.from(select.options).map((one) => [one.value, one.textContent ?? '', one.disabled])

describe("the project's scene theme row", () => {
  it("offers the day rotation, plain and the scene's themes, and stores a pick for this machine", () => {
    const view = renderProject({})

    const select = view.themeSelect()!
    expect(select.value).toBe('rotation')
    expect(optionsOf(select)).toEqual([
      ['rotation', 'Day rotation (default)', false],
      ['plain', 'Plain (no theme)', false],
      ['theme:Autumn', 'Autumn', false],
      ['theme:Frost', 'Frost', false]
    ])
    expect(view.container.textContent).toContain('Day rotation · default')
    expect(view.container.textContent).not.toContain('Day rotation is off')
    view.choose('theme:Autumn')
    expect(view.updates).toEqual([
      { orchestratorGameProjects: { repo1: { sceneTheme: 'Autumn' } } }
    ])
    view.unmount()
  })

  it("shows orca.yaml's pinned theme, overrides it, and clears the override when it is picked again", () => {
    const view = renderProject({}, { sceneTheme: 'frost' })

    expect(view.themeSelect()!.value).toBe('theme:Frost')
    expect(view.container.textContent).toContain('frost · from orca.yaml')
    // Why disabled: no layer stores the rotation, so only Reset gives orca.yaml's choice back.
    expect(optionsOf(view.themeSelect()!)[0]).toEqual(['rotation', 'Day rotation (default)', true])
    expect(view.container.textContent).toContain(
      "Day rotation is off because orca.yaml commits frost for everyone on this project; Settings can't store the rotation over it."
    )
    view.choose('plain')
    expect(view.updates.at(-1)).toEqual({
      orchestratorGameProjects: { repo1: { sceneTheme: 'plain' } }
    })
    view.unmount()

    const overridden = renderProject(
      { orchestratorGameProjects: { repo1: { sceneTheme: 'plain' } } },
      { sceneTheme: 'Frost' }
    )
    expect(overridden.themeSelect()!.value).toBe('plain')
    expect(overridden.container.textContent).toContain('Plain (no theme) · this machine')
    expect(overridden.container.textContent).toContain(
      'Day rotation is off because orca.yaml commits Frost'
    )
    overridden.choose('theme:Frost')
    expect(overridden.updates.at(-1)).toEqual({ orchestratorGameProjects: {} })
    overridden.unmount()
  })

  it('warns about a stored name the scene does not have, which keeps the rotation', () => {
    const view = renderProject({ orchestratorGameProjects: { repo1: { sceneTheme: 'Spring' } } })

    expect(view.themeSelect()!.value).toBe('unknown:Spring')
    expect(view.container.textContent).toContain(
      'This scene has no theme called Spring, so the day rotation picks one.'
    )
    view.unmount()
  })

  it('stays out of the way for a scene with no themes and no choice', () => {
    const view = renderProject({}, { scene: 'acme.space/orbit' })

    expect(view.themeSelect()).toBeUndefined()
    view.unmount()
  })
})

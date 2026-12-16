// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { GlobalSettings } from '../../../../../shared/global-settings-types'
import { CodexTerminalServerIsolationSetting } from './CodexTerminalServerIsolationSetting'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

const ISOLATION = 'Run each Codex terminal on its own server'
const WARNING = 'Warn when a Codex tab shares a server'

let container: HTMLDivElement
let root: Root

beforeEach(() => {
  container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
})

afterEach(() => {
  act(() => root.unmount())
  container.remove()
})

async function render(settings: Partial<GlobalSettings>, updateSettings = vi.fn()) {
  await act(async () => {
    root.render(
      <CodexTerminalServerIsolationSetting
        settings={settings as GlobalSettings}
        updateSettings={updateSettings}
      />
    )
  })
  return updateSettings
}

function toggle(label: string): HTMLButtonElement | undefined {
  return Array.from(container.querySelectorAll<HTMLButtonElement>('[role="switch"]')).find(
    (candidate) => candidate.getAttribute('aria-label') === label
  )
}

describe('CodexTerminalServerIsolationSetting', () => {
  it('reads both switches as on for settings saved before they existed', async () => {
    await render({})
    expect(toggle(ISOLATION)?.getAttribute('aria-checked')).toBe('true')
    expect(toggle(WARNING)?.getAttribute('aria-checked')).toBe('true')
  })

  it('writes each switch to its own setting', async () => {
    const updateSettings = await render({})
    await act(async () => toggle(ISOLATION)!.click())
    expect(updateSettings).toHaveBeenLastCalledWith({ codexTerminalServerIsolation: false })
    await act(async () => toggle(WARNING)!.click())
    expect(updateSettings).toHaveBeenLastCalledWith({ codexSharedServerWarning: false })
  })

  it('hides the warning switch once sharing is the chosen mode', async () => {
    const updateSettings = await render({ codexTerminalServerIsolation: false })
    expect(toggle(WARNING)).toBeUndefined()
    await act(async () => toggle(ISOLATION)!.click())
    expect(updateSettings).toHaveBeenLastCalledWith({ codexTerminalServerIsolation: true })
  })
})

// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { GlobalSettings } from '../../../../../shared/global-settings-types'
import {
  DeleteAgentHistoryWithWorkspaceSetting,
  getDeleteCliHistoryTitle,
  getDeleteOrcaChatsTitle
} from './DeleteAgentHistoryWithWorkspaceSetting'

globalThis.IS_REACT_ACT_ENVIRONMENT = true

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
  document.body.innerHTML = ''
})

async function render(settings: object, updateSettings = vi.fn()) {
  await act(async () => {
    root.render(
      <DeleteAgentHistoryWithWorkspaceSetting
        settings={settings as GlobalSettings}
        updateSettings={updateSettings}
      />
    )
  })
  return updateSettings
}

function toggle(label: string): HTMLButtonElement {
  const found = Array.from(container.querySelectorAll<HTMLButtonElement>('[role="switch"]')).find(
    (candidate) => candidate.getAttribute('aria-label') === label
  )
  if (!found) {
    throw new Error(`no switch ${label}`)
  }
  return found
}

function button(text: string): HTMLButtonElement {
  const found = Array.from(document.body.querySelectorAll<HTMLButtonElement>('button')).find(
    (candidate) => candidate.textContent === text
  )
  if (!found) {
    throw new Error(`no button ${text}`)
  }
  return found
}

describe('DeleteAgentHistoryWithWorkspaceSetting', () => {
  it('starts off, and turning it on asks first and writes only after Turn on', async () => {
    const update = await render({})
    expect(toggle(getDeleteOrcaChatsTitle()).getAttribute('aria-checked')).toBe('false')
    await act(async () => toggle(getDeleteOrcaChatsTitle()).click())
    expect(update).not.toHaveBeenCalled()
    await act(async () => button('Turn on').click())
    expect(update).toHaveBeenCalledWith({
      deleteOrcaChatsWithWorkspace: true,
      deleteAgentTranscriptsWithWorkspace: false,
      deleteChatHistoryWithWorkspace: false
    })
  })

  it('writes nothing when the confirmation is cancelled', async () => {
    const update = await render({})
    await act(async () => toggle(getDeleteCliHistoryTitle()).click())
    await act(async () => button('Cancel').click())
    expect(update).not.toHaveBeenCalled()
  })

  it('turns an on switch off at once and keeps the older combined switch in step', async () => {
    const update = await render({
      deleteOrcaChatsWithWorkspace: true,
      deleteAgentTranscriptsWithWorkspace: true,
      deleteChatHistoryWithWorkspace: true
    })
    expect(toggle(getDeleteCliHistoryTitle()).getAttribute('aria-checked')).toBe('true')
    await act(async () => toggle(getDeleteCliHistoryTitle()).click())
    expect(update).toHaveBeenCalledWith({
      deleteOrcaChatsWithWorkspace: true,
      deleteAgentTranscriptsWithWorkspace: false,
      deleteChatHistoryWithWorkspace: false
    })
  })
})

// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { describe, expect, it } from 'vitest'
import type { GlobalSettings } from '../../../../shared/global-settings-types'
import { OnboardingLeadModel } from './OnboardingLeadModel'

function render(
  settings: Pick<GlobalSettings, 'orchestratorGameProjects'>,
  updates: Partial<GlobalSettings>[]
): { container: HTMLDivElement; unmount: () => void } {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  act(() => {
    root.render(
      <OnboardingLeadModel
        repoId="repo1"
        settings={settings}
        updateSettings={(update) => updates.push(update)}
      />
    )
  })
  return {
    container,
    unmount: () => {
      act(() => root.unmount())
      container.remove()
    }
  }
}

function commit(input: HTMLInputElement, text: string): void {
  act(() => {
    const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
    setter?.call(input, text)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
  act(() => {
    input.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
  })
}

describe('OnboardingLeadModel', () => {
  it("writes the model to this project's lead on this machine, the same setting Settings edits", () => {
    const updates: Partial<GlobalSettings>[] = []
    const view = render(
      { orchestratorGameProjects: { repo1: { orchestrator: { agent: 'codex' } } } },
      updates
    )
    const input = view.container.querySelector<HTMLInputElement>('input[aria-label="Model"]')
    expect(input).toBeTruthy()
    commit(input as HTMLInputElement, ' opus ')
    expect(updates).toEqual([
      { orchestratorGameProjects: { repo1: { orchestrator: { agent: 'codex', model: 'opus' } } } }
    ])
    view.unmount()
  })

  it('shows the stored model and refuses an id the lead would drop', () => {
    const updates: Partial<GlobalSettings>[] = []
    const view = render(
      { orchestratorGameProjects: { repo1: { orchestrator: { model: 'sonnet' } } } },
      updates
    )
    const input = view.container.querySelector<HTMLInputElement>('input[aria-label="Model"]')
    expect(input?.value).toBe('sonnet')
    commit(input as HTMLInputElement, 'not a model!')
    expect(updates).toEqual([])
    expect(view.container.querySelector('[role="alert"]')).toBeTruthy()
    view.unmount()
  })
})

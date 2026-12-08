// @vitest-environment happy-dom

import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { Bot, Network } from 'lucide-react'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { getDefaultSettings } from '../../../../shared/constants'
import { SettingsSidebar } from './SettingsSidebar'
import { TooltipProvider } from '../ui/tooltip'

vi.mock('@/hooks/useShortcutLabel', () => ({
  useShortcutLabel: () => '⌘F',
  useShortcutKeyComboDetails: () => [{ keys: ['⌘', 'F'], doubleTap: false }]
}))

vi.mock('./settings-setup-guide-progress', () => ({
  useSettingsSetupGuideProgress: () => ({
    ready: true,
    doneCount: 5,
    total: 8,
    firstIncompleteStepId: 'agent-capabilities'
  })
}))

const mountedRoots: Root[] = []

async function mountSidebar(
  onSelectSection = vi.fn(),
  onSearchChange = vi.fn()
): Promise<HTMLDivElement> {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  mountedRoots.push(root)
  await act(async () => {
    root.render(
      <TooltipProvider>
        <SettingsSidebar
          activeSectionId="orchestration"
          settings={getDefaultSettings('/tmp')}
          generalGroups={[
            {
              id: 'capabilities',
              title: 'AI Capabilities',
              sections: [
                { id: 'agents', title: 'Agents', icon: Bot },
                { id: 'orchestration', title: 'Orchestration', icon: Network }
              ]
            }
          ]}
          repoSections={[]}
          hasRepos={false}
          searchQuery=""
          onBack={vi.fn()}
          onSearchChange={onSearchChange}
          onSelectSection={onSelectSection}
        />
      </TooltipProvider>
    )
  })
  return container
}

function sectionToggle(container: HTMLElement): HTMLButtonElement {
  const toggle = container.querySelector<HTMLButtonElement>('button[aria-expanded]')
  if (!toggle) {
    throw new Error('no settings section toggle rendered')
  }
  return toggle
}

function navList(container: HTMLElement, toggle: HTMLButtonElement): HTMLElement {
  const id = toggle.getAttribute('aria-controls')
  const list = id ? container.querySelector<HTMLElement>(`[id="${id}"]`) : null
  if (!list) {
    throw new Error('the toggle controls no section list')
  }
  return list
}

// Why: happy-dom applies no Tailwind, so say whether the toggle row is displayed (below sm) or not.
function setToggleDisplayed(toggle: HTMLButtonElement, displayed: boolean): void {
  vi.spyOn(toggle, 'getClientRects').mockReturnValue(
    (displayed ? [new DOMRect(0, 0, 200, 28)] : []) as unknown as DOMRectList
  )
}

function pressEscape(target: HTMLElement): KeyboardEvent {
  const event = new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
  act(() => {
    target.dispatchEvent(event)
  })
  return event
}

function typeInto(input: HTMLInputElement, value: string): void {
  const setValue = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set
  act(() => {
    setValue?.call(input, value)
    input.dispatchEvent(new Event('input', { bubbles: true }))
  })
}

describe('SettingsSidebar at narrow widths', () => {
  afterEach(() => {
    for (const root of mountedRoots.splice(0)) {
      act(() => root.unmount())
    }
    document.body.innerHTML = ''
  })

  it('folds the section list behind a toggle that names the open section', async () => {
    const container = await mountSidebar()
    const toggle = sectionToggle(container)

    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(toggle.textContent).toContain('Orchestration')
    expect(toggle.getAttribute('aria-label')).toBe('Settings sections, Orchestration')
    expect(toggle.parentElement?.className).toContain('max-sm:block')
    expect(navList(container, toggle).className).toContain('max-sm:hidden')
  })

  it('unfolds the list on the toggle and folds it again once a section is picked', async () => {
    const onSelectSection = vi.fn()
    const container = await mountSidebar(onSelectSection)
    const toggle = sectionToggle(container)

    await act(async () => toggle.click())
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(navList(container, toggle).className).not.toContain('max-sm:hidden')

    const agents = Array.from(navList(container, toggle).querySelectorAll('button')).find(
      (button) => button.textContent?.includes('Agents')
    )
    await act(async () => agents?.click())

    expect(onSelectSection).toHaveBeenCalledWith('agents', expect.any(Object))
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(navList(container, toggle).className).toContain('max-sm:hidden')
  })

  it('keeps keyboard focus on the toggle when a picked row hides with the list', async () => {
    const container = await mountSidebar()
    const toggle = sectionToggle(container)
    setToggleDisplayed(toggle, true)
    await act(async () => toggle.click())

    const agents = Array.from(navList(container, toggle).querySelectorAll('button')).find(
      (button) => button.textContent?.includes('Agents')
    )
    agents?.focus()
    await act(async () => agents?.click())

    expect(document.activeElement).toBe(toggle)
  })

  it('folds the open list on Escape without letting Settings close behind it', async () => {
    const container = await mountSidebar()
    const toggle = sectionToggle(container)
    setToggleDisplayed(toggle, true)
    await act(async () => toggle.click())
    const row = navList(container, toggle).querySelector<HTMLButtonElement>('button')
    row?.focus()
    // Why: Settings closes on a document keydown Escape unless defaultPrevented when it arrives.
    let preventedAtDocument: boolean | null = null
    const recordAtDocument = (event: KeyboardEvent): void => {
      preventedAtDocument = event.defaultPrevented
    }
    document.addEventListener('keydown', recordAtDocument)

    pressEscape(row ?? toggle)
    document.removeEventListener('keydown', recordAtDocument)

    expect(preventedAtDocument).toBe(true)
    expect(toggle.getAttribute('aria-expanded')).toBe('false')
    expect(document.activeElement).toBe(toggle)
  })

  it('leaves Escape to Settings at sm and above, where the toggle is not displayed', async () => {
    const container = await mountSidebar()
    const toggle = sectionToggle(container)
    await act(async () => toggle.click())
    setToggleDisplayed(toggle, false)

    const event = pressEscape(navList(container, toggle))

    expect(event.defaultPrevented).toBe(false)
  })

  it('unfolds the list when a search starts, so every match stays reachable', async () => {
    const onSearchChange = vi.fn()
    const container = await mountSidebar(vi.fn(), onSearchChange)
    const toggle = sectionToggle(container)
    const search = container.querySelector<HTMLInputElement>('input')
    if (!search) {
      throw new Error('no search input rendered')
    }

    typeInto(search, 'term')

    expect(onSearchChange).toHaveBeenCalledWith('term')
    expect(toggle.getAttribute('aria-expanded')).toBe('true')
    expect(navList(container, toggle).className).not.toContain('max-sm:hidden')
  })
})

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

async function mountSidebar(onSelectSection = vi.fn()): Promise<HTMLDivElement> {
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
          onSearchChange={vi.fn()}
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
})

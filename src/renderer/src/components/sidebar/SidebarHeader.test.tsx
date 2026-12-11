// @vitest-environment happy-dom
// ORCA-1131: the Spanish sidebar still titled its list "Projects".
import { act } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import type { ReactNode } from 'react'
import { afterEach, describe, expect, it, vi } from 'vitest'

const mocks = vi.hoisted(() => ({ groupBy: 'repo' }))

vi.mock('@/store', () => ({
  useAppStore: (selector: (state: Record<string, unknown>) => unknown) =>
    selector({ openModal: vi.fn(), groupBy: mocks.groupBy, repos: [{ id: 'r1' }] })
}))
vi.mock('@/hooks/useShortcutLabel', () => ({ useShortcutLabel: () => '' }))
vi.mock('./SidebarWorkspaceOptionsMenu', () => ({ default: () => null }))
vi.mock('./SidebarProjectOrderMenu', () => ({ default: () => <i data-sort-menu-stub /> }))
vi.mock('./WorkspaceBoardButton', () => ({ WorkspaceBoardButton: () => <i data-board-stub /> }))
vi.mock('./ScrollToCurrentWorkspaceToolbarButton', () => ({
  ScrollToCurrentWorkspaceToolbarButton: () => <i data-reveal-stub />
}))
vi.mock('@/components/ui/tooltip', () => ({
  Tooltip: ({ children }: { children: ReactNode }) => <>{children}</>,
  TooltipContent: ({ children }: { children: ReactNode }) => <>{children}</>,
  TooltipTrigger: ({ children }: { children: ReactNode }) => <>{children}</>
}))

import { i18n } from '../../i18n/i18n'
import SidebarHeader from './SidebarHeader'

const HEADER_PROPS = {
  onWorkspaceBoardMenuOpenChange: vi.fn(),
  workspaceBoardOpen: false,
  workspaceBoardDragPreviewOpen: false,
  onWorkspaceBoardToggle: vi.fn()
}

function sectionTitle(): string | undefined {
  const markup = renderToStaticMarkup(<SidebarHeader {...HEADER_PROPS} />)
  return /data-sidebar-section-title="[^"]+">([^<]+)</.exec(markup)?.[1]
}

describe('SidebarHeader section title', () => {
  afterEach(async () => {
    mocks.groupBy = 'repo'
    await i18n.changeLanguage('en')
  })

  it('names the list in the UI language', async () => {
    await i18n.changeLanguage('es')
    expect(sectionTitle()).toBe('Proyectos')
    mocks.groupBy = 'none'
    expect(sectionTitle()).toBe('Espacios de trabajo')
  })

  it('renames the list when the language changes after mount', async () => {
    const container = document.createElement('div')
    document.body.appendChild(container)
    const root = createRoot(container)
    await act(async () => {
      root.render(<SidebarHeader {...HEADER_PROPS} />)
    })
    const title = (): string | null | undefined =>
      container.querySelector('[data-sidebar-section-title]')?.textContent

    expect(title()).toBe('Projects')
    await act(async () => {
      await i18n.changeLanguage('es')
    })
    expect(title()).toBe('Proyectos')
    act(() => root.unmount())
    container.remove()
  })

  it('keeps English titles in English', () => {
    expect(sectionTitle()).toBe('Projects')
    mocks.groupBy = 'none'
    expect(sectionTitle()).toBe('Workspaces')
  })
})

describe('SidebarHeader sort button (ORCA-1216 §5)', () => {
  afterEach(() => {
    mocks.groupBy = 'repo'
  })

  const markup = (): string => renderToStaticMarkup(<SidebarHeader {...HEADER_PROPS} />)

  it('offers the project order only while the list is grouped by project', () => {
    expect(markup()).toContain('data-sort-menu-stub')
    mocks.groupBy = 'none'
    expect(markup()).not.toContain('data-sort-menu-stub')
  })
})

describe('SidebarHeader list controls', () => {
  it('holds the Workspace board and Reveal, once each, beside the list title', () => {
    const markup = renderToStaticMarkup(<SidebarHeader {...HEADER_PROPS} />)
    expect(markup.match(/data-board-stub/g)).toHaveLength(1)
    expect(markup.match(/data-reveal-stub/g)).toHaveLength(1)
  })
})

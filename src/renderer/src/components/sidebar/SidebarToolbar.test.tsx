// @vitest-environment happy-dom

import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { AppState } from '@/store'
import { i18n } from '@/i18n/i18n'
import es from '@/i18n/locales/es.json'
import SidebarToolbar from './SidebarToolbar'

const mocks = vi.hoisted(() => ({
  activeTooltipOpen: false,
  state: {
    persistedUIReady: true,
    featureInteractions: {}
  } as Partial<AppState>
}))

vi.mock('@/store', () => ({
  useAppStore: (selector: (state: Partial<AppState>) => unknown) => selector(mocks.state)
}))

vi.mock('@/components/ui/tooltip', () => ({
  Tooltip: ({ children, open }: { children: ReactNode; open?: boolean }) => {
    mocks.activeTooltipOpen = open === true
    return <>{children}</>
  },
  TooltipTrigger: ({ children }: { children: ReactNode }) => <>{children}</>,
  TooltipContent: ({ children }: { children: ReactNode }) =>
    mocks.activeTooltipOpen ? <span>{children}</span> : null
}))

vi.mock('./ScrollToCurrentWorkspaceToolbarButton', () => ({
  ScrollToCurrentWorkspaceToolbarButton: () => <button type="button">Current workspace</button>
}))

const roots: Root[] = []

async function renderToolbar(onWorkspaceBoardToggle = vi.fn()): Promise<{
  container: HTMLDivElement
  rerender: (nextToggle?: () => void) => Promise<void>
  onWorkspaceBoardToggle: ReturnType<typeof vi.fn>
}> {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  roots.push(root)

  // Why a new toggle: the mocked store does not notify, so a new prop stands in for a store update past the memo.
  const render = async (nextToggle: () => void = onWorkspaceBoardToggle): Promise<void> => {
    await act(async () => {
      root.render(<SidebarToolbar workspaceBoardOpen={false} onWorkspaceBoardToggle={nextToggle} />)
    })
  }
  await render()

  return { container, rerender: render, onWorkspaceBoardToggle }
}

describe('SidebarToolbar moved workspace board hint', () => {
  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    window.localStorage.clear()
    mocks.activeTooltipOpen = false
    mocks.state = {
      persistedUIReady: true,
      featureInteractions: {}
    }
  })

  afterEach(async () => {
    roots.splice(0).forEach((root) => {
      act(() => root.unmount())
    })
    document.body.replaceChildren()
    vi.clearAllMocks()
    // Why: the language-change case mutates the shared i18n instance; restore
    // here so a failing assertion cannot leave later tests running in Korean.
    await i18n.changeLanguage('en')
  })

  it('does not show the moved hint to brand-new users after their first board click', async () => {
    const onWorkspaceBoardToggle = vi.fn(() => {
      mocks.state = {
        ...mocks.state,
        featureInteractions: {
          'workspace-board': { firstInteractedAt: Date.now(), interactionCount: 1 }
        }
      }
    })
    const { container, rerender } = await renderToolbar(onWorkspaceBoardToggle)

    expect(container.textContent).not.toContain('Workspace board moved to the bottom bar')

    const boardButton = container.querySelector<HTMLButtonElement>(
      'button[aria-label="Workspace board"]'
    )
    expect(boardButton).not.toBeNull()
    await act(async () => {
      boardButton?.click()
    })
    await rerender()

    expect(onWorkspaceBoardToggle).toHaveBeenCalledOnce()
    expect(container.textContent).not.toContain('Workspace board moved to the bottom bar')
    expect(window.localStorage.getItem('orca.workspaceBoardMovedHintSeen.v1')).toBeNull()
  })

  it('shows the moved hint once to users who had already used the workspace board', async () => {
    mocks.state = {
      persistedUIReady: true,
      featureInteractions: {
        'workspace-board': { firstInteractedAt: 100, interactionCount: 2 }
      }
    }

    const { container } = await renderToolbar()

    expect(container.textContent).toContain('Workspace board moved to the bottom bar')
    expect(window.localStorage.getItem('orca.workspaceBoardMovedHintSeen.v1')).toBe('true')
  })

  // ORCA-1093: a narrow window draws the Team panel over this button, and the hint then lay over the dock.
  it('keeps the moved hint hidden while something covers the board button, and shows it once uncovered', async () => {
    vi.useFakeTimers()
    const panel = document.createElement('div')
    let covering: Element | null = panel
    const hitTest = vi.spyOn(document, 'elementFromPoint').mockImplementation(() => covering)
    mocks.state = {
      persistedUIReady: true,
      featureInteractions: {
        'workspace-board': { firstInteractedAt: 100, interactionCount: 2 }
      }
    }
    try {
      const { container } = await renderToolbar()
      expect(hitTest).toHaveBeenCalled()
      expect(container.textContent).not.toContain('Workspace board moved to the bottom bar')

      covering = null
      await act(async () => {
        vi.advanceTimersByTime(250)
      })
      expect(container.textContent).toContain('Workspace board moved to the bottom bar')
    } finally {
      vi.useRealTimers()
    }
  })

  // ORCA-1220: the narrow-width drawer must not open under the hint, which would also take its Escape.
  it('hides the moved hint as soon as the right panel opens over the board button', async () => {
    vi.useFakeTimers()
    let covering: Element | null = null
    vi.spyOn(document, 'elementFromPoint').mockImplementation(() => covering)
    mocks.state = {
      persistedUIReady: true,
      rightSidebarOpen: false,
      featureInteractions: {
        'workspace-board': { firstInteractedAt: 100, interactionCount: 2 }
      }
    }
    try {
      const { container, rerender } = await renderToolbar()
      expect(container.textContent).toContain('Workspace board moved to the bottom bar')

      covering = document.createElement('div')
      mocks.state = { ...mocks.state, rightSidebarOpen: true }
      await rerender(vi.fn())
      expect(container.textContent).not.toContain('Workspace board moved to the bottom bar')
    } finally {
      vi.useRealTimers()
    }
  })

  // ORCA-1256: a hint opened over the Help menu became the top layer and took the Escape meant for the menu.
  it('keeps the moved hint closed while a menu or dialog is open', async () => {
    vi.useFakeTimers()
    vi.spyOn(document, 'elementFromPoint').mockImplementation(() => null)
    mocks.state = {
      persistedUIReady: true,
      featureInteractions: {
        'workspace-board': { firstInteractedAt: 100, interactionCount: 2 }
      }
    }
    try {
      const { container } = await renderToolbar()
      expect(container.textContent).toContain('Workspace board moved to the bottom bar')

      for (const role of ['menu', 'dialog']) {
        const layer = document.createElement('div')
        layer.setAttribute('role', role)
        document.body.appendChild(layer)
        await act(async () => {
          vi.advanceTimersByTime(250)
        })
        // A custom role="dialog" chip is not a Radix layer and cannot take the Escape.
        expect(container.textContent).toContain('Workspace board moved to the bottom bar')

        layer.setAttribute('data-state', 'open')
        await act(async () => {
          vi.advanceTimersByTime(250)
        })
        expect(container.textContent).not.toContain('Workspace board moved to the bottom bar')

        layer.remove()
        await act(async () => {
          vi.advanceTimersByTime(250)
        })
        expect(container.textContent).toContain('Workspace board moved to the bottom bar')
      }
    } finally {
      vi.useRealTimers()
    }
  })

  // Why: the toolbar is a React.memo boundary whose props never change on a
  // language switch, so without its own useTranslation() subscription it keeps
  // the English copy it rendered at boot (the persisted locale is applied
  // asynchronously, after the lazy catalog loads).
  it('relabels itself when the UI language changes after mount', async () => {
    const { container } = await renderToolbar()
    expect(container.querySelector('button[aria-label="Workspace board"]')).not.toBeNull()

    await act(async () => {
      await i18n.changeLanguage('es')
    })

    // Why: read the expected copy from the catalog instead of hardcoding it, so
    // editing the Spanish wording cannot fail this test as a bogus stale-render
    // report.
    const localized = es.auto.components.sidebar.SidebarToolbar['49f62c5665']
    expect(localized).not.toBe('Workspace board')
    expect(container.querySelector(`button[aria-label="${localized}"]`)).not.toBeNull()
  })

  // ORCA-1652: Settings and Help moved to the rail's foot, so the footer keeps only workspace controls.
  it('keeps account, settings and help controls out of the sidebar footer', async () => {
    const { container } = await renderToolbar()

    expect(container.textContent).not.toContain('Profile')
    expect(container.textContent).not.toContain('Settings')
  })
})

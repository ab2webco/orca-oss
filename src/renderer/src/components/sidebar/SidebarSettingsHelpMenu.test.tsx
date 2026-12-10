// @vitest-environment happy-dom

import { act, type ReactNode } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { SidebarSettingsHelpMenu } from './SidebarSettingsHelpMenu'

const mocks = vi.hoisted(() => ({
  openModal: vi.fn(),
  openSettingsPage: vi.fn(),
  openSettingsTarget: vi.fn(),
  appRestart: vi.fn(),
  updaterCheck: vi.fn(),
  shellOpenUrl: vi.fn(),
  useShortcutKeyDetails: vi.fn(),
  setupProgress: {
    ready: true,
    coreDoneCount: 2,
    coreTotal: 5,
    stepDone: {}
  }
}))

let updateStatus = { state: 'idle' } as const
const roots: Root[] = []

vi.mock('@/store', () => ({
  useAppStore: (selector: (state: unknown) => unknown) =>
    selector({
      openModal: mocks.openModal,
      openSettingsPage: mocks.openSettingsPage,
      openSettingsTarget: mocks.openSettingsTarget,
      updateStatus
    })
}))

vi.mock('@/hooks/useShortcutLabel', () => ({
  useShortcutKeyDetails: mocks.useShortcutKeyDetails
}))

vi.mock('@/hooks/useMountedRef', () => ({
  useMountedRef: () => ({ current: true })
}))

vi.mock('../onboarding/show-onboarding-event', () => ({
  showOnboardingFromRenderer: vi.fn()
}))

vi.mock('../setup-guide/use-setup-guide-progress', () => ({
  useSetupGuideProgress: () => mocks.setupProgress
}))

vi.mock('../setup-guide/SetupGuideProgressRing', () => ({
  SetupGuideProgressRing: () => <span data-testid="setup-guide-progress-ring" />
}))

vi.mock('@/components/ui/dropdown-menu', () => ({
  DropdownMenu: ({ children }: { children: ReactNode }) => <>{children}</>,
  DropdownMenuContent: ({ children }: { children: ReactNode }) => <>{children}</>,
  DropdownMenuItem: ({
    children,
    disabled,
    onPointerDown,
    onSelect,
    title
  }: {
    children: ReactNode
    disabled?: boolean
    onPointerDown?: (event: React.PointerEvent<HTMLButtonElement>) => void
    onSelect?: (event: Event) => void
    title?: string
  }) => (
    <button
      data-testid="menu-item"
      disabled={disabled}
      onClick={() => onSelect?.(new Event('menu.itemSelect'))}
      onPointerDown={onPointerDown}
      title={title}
    >
      {children}
    </button>
  ),
  DropdownMenuSeparator: () => <hr />,
  DropdownMenuShortcut: ({ children }: { children: ReactNode }) => <span>{children}</span>,
  DropdownMenuTrigger: ({ children }: { children: ReactNode }) => <>{children}</>
}))

vi.mock('@/components/ui/tooltip', () => ({
  Tooltip: ({ children }: { children: ReactNode }) => <>{children}</>,
  TooltipContent: ({ children }: { children: ReactNode }) => <>{children}</>,
  TooltipTrigger: ({ children }: { children: ReactNode }) => <>{children}</>
}))

vi.mock('@/components/ui/button', () => ({
  Button: ({
    children,
    onClick,
    'aria-label': ariaLabel
  }: {
    children: ReactNode
    onClick?: (event: React.MouseEvent) => void
    'aria-label'?: string
  }) => (
    <button data-testid="trigger-button" aria-label={ariaLabel} onClick={onClick}>
      {children}
    </button>
  )
}))

vi.mock('sonner', () => ({
  toast: {
    info: vi.fn(),
    error: vi.fn()
  }
}))

vi.mock('./SidebarFeedbackDialog', () => ({
  SidebarFeedbackDialog: () => <div data-testid="feedback-dialog" />
}))

function installWindowApi(): void {
  Object.assign(window, {
    api: {
      app: {
        restart: mocks.appRestart
      },
      shell: {
        openUrl: mocks.shellOpenUrl
      },
      updater: {
        check: mocks.updaterCheck
      }
    }
  })
}

async function renderMenu(): Promise<HTMLDivElement> {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  roots.push(root)

  await act(async () => {
    root.render(<SidebarSettingsHelpMenu />)
  })

  return container
}

function findMenuItem(container: HTMLElement, label: string): HTMLButtonElement {
  const button = Array.from(
    container.querySelectorAll<HTMLButtonElement>('[data-testid="menu-item"]')
  ).find((element) => element.textContent?.includes(label))
  expect(button).toBeDefined()
  return button as HTMLButtonElement
}

describe('SidebarSettingsHelpMenu', () => {
  beforeEach(() => {
    globalThis.IS_REACT_ACT_ENVIRONMENT = true
    vi.clearAllMocks()
    installWindowApi()
    mocks.useShortcutKeyDetails.mockReturnValue({ keys: ['⌘', ','], doubleTap: false })
    updateStatus = { state: 'idle' }
    mocks.setupProgress = {
      ready: true,
      coreDoneCount: 2,
      coreTotal: 5,
      stepDone: {}
    }
  })

  afterEach(() => {
    roots.splice(0).forEach((root) => {
      act(() => root.unmount())
    })
    document.body.replaceChildren()
  })

  // ORCA-1652: the rail foot is one gear; Help folds into its menu, as upstream's does.
  it('renders one gear button named Settings and no Help button', () => {
    const html = renderToStaticMarkup(<SidebarSettingsHelpMenu />)
    expect(html).toContain('aria-label="Settings"')
    expect(html).not.toContain('aria-label="Help"')
    expect(html).not.toContain('lucide-circle-question-mark')
    expect(html.match(/data-team-rail=/g)).toHaveLength(1)
  })

  it('opens the account, then Settings, in its first groups', async () => {
    const container = await renderMenu()
    const labels = Array.from(container.querySelectorAll('[data-testid="menu-item"]')).map(
      (item) => item.textContent ?? ''
    )
    expect(labels[0]).toContain('Orca account')
    expect(labels.findIndex((label) => label.startsWith('Settings'))).toBeLessThan(
      labels.indexOf('Keyboard Shortcuts')
    )
  })

  it('renders Send Feedback menu item', () => {
    const html = renderToStaticMarkup(<SidebarSettingsHelpMenu />)
    expect(html).toContain('Send Feedback')
  })

  it('renders Keyboard Shortcuts menu item', () => {
    const html = renderToStaticMarkup(<SidebarSettingsHelpMenu />)
    expect(html).toContain('Keyboard Shortcuts')
  })

  it('renders Milestones with progress when setup is incomplete', () => {
    const html = renderToStaticMarkup(<SidebarSettingsHelpMenu />)
    expect(html).toContain('Milestones')
    expect(html).toContain('data-testid="setup-guide-progress-ring"')
  })

  it('hides Milestones when setup is complete', () => {
    mocks.setupProgress = {
      ready: true,
      coreDoneCount: 5,
      coreTotal: 5,
      stepDone: {}
    }
    const html = renderToStaticMarkup(<SidebarSettingsHelpMenu />)
    expect(html).not.toContain('Milestones')
  })

  it('renders the Onboarding menu item by default', () => {
    const html = renderToStaticMarkup(<SidebarSettingsHelpMenu />)
    expect(html).toContain('Onboarding')
  })

  it('renders Restart Orca by default', () => {
    const html = renderToStaticMarkup(<SidebarSettingsHelpMenu />)
    expect(html).toContain('Restart Orca')
  })

  it('renders Docs link', () => {
    const html = renderToStaticMarkup(<SidebarSettingsHelpMenu />)
    expect(html).toContain('Docs')
  })

  it('renders Changelog link', () => {
    const html = renderToStaticMarkup(<SidebarSettingsHelpMenu />)
    expect(html).toContain('Changelog')
  })

  it('renders GitHub link', () => {
    const html = renderToStaticMarkup(<SidebarSettingsHelpMenu />)
    expect(html).toContain('GitHub')
  })

  it('opens only destinations this project owns', async () => {
    const container = await renderMenu()
    const items = Array.from(
      container.querySelectorAll<HTMLButtonElement>('[data-testid="menu-item"]')
    ).filter((item) => item.querySelector('.lucide-external-link'))
    expect(items.map((item) => item.textContent)).toEqual(['Docs', 'Changelog', 'GitHub'])

    await act(async () => {
      items.forEach((item) => item.click())
    })

    expect(mocks.shellOpenUrl.mock.calls.map(([url]) => url)).toEqual([
      'https://github.com/ab2webco/orca-oss/blob/main/docs/user/README.md',
      'https://github.com/ab2webco/orca-oss/releases',
      'https://github.com/ab2webco/orca-oss'
    ])
  })

  it('renders Check for Updates menu item', () => {
    const html = renderToStaticMarkup(<SidebarSettingsHelpMenu />)
    expect(html).toContain('Check for Updates')
    expect(html).toMatch(/(⇧\+click|Shift\+click) checks the latest RC/)
    expect(html).toMatch(/(⌘\+click|Ctrl\+click) checks the latest perf build/)
  })

  it('passes update-check modifier options through the updater bridge', async () => {
    const container = await renderMenu()
    const checkButton = findMenuItem(container, 'Check for Updates')
    const primaryModifier = navigator.userAgent.includes('Mac')
      ? { metaKey: true }
      : { ctrlKey: true }

    await act(async () => {
      checkButton.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, shiftKey: true }))
      checkButton.click()
    })
    await act(async () => {
      checkButton.dispatchEvent(
        new MouseEvent('pointerdown', { bubbles: true, ...primaryModifier })
      )
      checkButton.click()
    })
    await act(async () => {
      checkButton.click()
    })

    // Why: Alt is the only in-app route to a lab RC, which ordinary checks exclude by tag shape.
    await act(async () => {
      checkButton.dispatchEvent(
        // Why: the lab RC channel moved to Alt+Shift so upstream keeps plain Alt for choosing a
        // local macOS build; plain Alt here would assert the wrong channel.
        new MouseEvent('pointerdown', { bubbles: true, altKey: true, shiftKey: true })
      )
      checkButton.click()
    })

    expect(mocks.updaterCheck).toHaveBeenNthCalledWith(1, {
      includePrerelease: true,
      includePerfPrerelease: false,
      includeLabRcPrerelease: false
    })
    expect(mocks.updaterCheck).toHaveBeenNthCalledWith(2, {
      includePrerelease: false,
      includePerfPrerelease: true,
      includeLabRcPrerelease: false
    })
    expect(mocks.updaterCheck).toHaveBeenNthCalledWith(3, {
      includePrerelease: false,
      includePerfPrerelease: false,
      includeLabRcPrerelease: false
    })
    expect(mocks.updaterCheck).toHaveBeenNthCalledWith(4, {
      includePrerelease: false,
      includePerfPrerelease: false,
      includeLabRcPrerelease: true
    })
  })

  it('shows the Settings shortcut beside its menu item', () => {
    const html = renderToStaticMarkup(<SidebarSettingsHelpMenu />)
    expect(html).toContain('⌘')
    expect(html).toContain('>,</span>')
  })
})

// @vitest-environment happy-dom

import '@testing-library/jest-dom/vitest'

import { act, cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { NativeChatPaneStatusLine } from '../../../../shared/native-chat-pane-status-line'

const storeState = {
  tabsByWorktree: { 'wt-1': [{ id: 'tab-1' }] },
  worktreesByRepo: { 'repo-1': [{ id: 'wt-1', repoId: 'repo-1', path: '/work/orca-1687' }] },
  repos: [{ id: 'repo-1', connectionId: 'devbox' }],
  claudeAccountRoster: { accounts: [{ id: 'acct-1', email: 'dev@example.com' }] }
}

vi.mock('@/store', () => ({
  useAppStore: (selector: (state: typeof storeState) => unknown) => selector(storeState)
}))

import { NativeChatComposerFooter } from './NativeChatComposerFooter'
import { TooltipProvider } from '@/components/ui/tooltip'
import { resetNativeChatPaneStatusLinesForTests } from './native-chat-pane-status-line-store'

let push: ((line: NativeChatPaneStatusLine) => void) | null = null

function line(contextPercent: number): NativeChatPaneStatusLine {
  return {
    paneKey: 'tab-1:leaf-1',
    accountId: 'acct-1',
    contextPercent,
    fiveHourPercent: 42,
    sevenDayPercent: 9.6,
    updatedAt: contextPercent
  }
}

beforeEach(() => {
  resetNativeChatPaneStatusLinesForTests()
  push = null
  ;(window as unknown as { api: unknown }).api = {
    nativeChat: {
      paneStatusLines: () => Promise.resolve([]),
      onPaneStatusLine: (callback: (line: NativeChatPaneStatusLine) => void) => {
        push = callback
        return () => {}
      }
    }
  }
})

afterEach(() => {
  cleanup()
})

function renderFooter(): void {
  render(
    <TooltipProvider>
      <NativeChatComposerFooter terminalTabId="tab-1" paneKey="tab-1:leaf-1" />
    </TooltipProvider>
  )
}

function footer(): HTMLElement {
  return document.querySelector('[data-native-chat-composer-footer]') as HTMLElement
}

describe('NativeChatComposerFooter', () => {
  it('shows machine and folder chips before the pane reports, then context, quota and account', () => {
    renderFooter()
    expect(footer()).toHaveTextContent('devbox')
    expect(footer()).toHaveTextContent('orca-1687')
    expect(footer().querySelector('[data-native-chat-footer-meter-fill]')).toBeNull()

    act(() => push?.(line(35)))
    expect(footer()).toHaveTextContent('35%')
    expect(screen.getByLabelText('Context used: 35%')).toBeInTheDocument()
    expect(
      screen.getByLabelText('5-hour limit: 42% used · 7-day limit: 10% used')
    ).toBeInTheDocument()
    expect(footer().querySelector('[data-native-chat-footer-account]')).toHaveTextContent('DE')
    expect(screen.getByLabelText('dev@example.com')).toBeInTheDocument()
    // Why: the raw email is never printed in the row, only on hover.
    expect(footer()).not.toHaveTextContent('dev@example.com')
  })

  it('colors the context meter with the status bar thresholds', () => {
    renderFooter()
    act(() => push?.(line(85)))
    const fill = footer().querySelector('[data-native-chat-footer-meter-fill]') as HTMLElement
    expect(fill.className).toContain('bg-red-500')
    expect(fill.style.width).toBe('85%')
  })

  it('names the local machine the way the rest of the desktop does', () => {
    storeState.repos = [{ id: 'repo-1', connectionId: undefined } as never]
    renderFooter()
    expect(footer()).toHaveTextContent('This computer')
    storeState.repos = [{ id: 'repo-1', connectionId: 'devbox' }]
  })

  it("ignores another pane's report", () => {
    renderFooter()
    act(() => push?.({ ...line(35), paneKey: 'tab-2:leaf-1' }))
    expect(footer()).not.toHaveTextContent('%')
  })
})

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

describe('NativeChatComposerFooter', () => {
  it('shows machine and folder before the pane reports, then its live context, account and quota', () => {
    render(<NativeChatComposerFooter terminalTabId="tab-1" paneKey="tab-1:leaf-1" />)
    const footer = document.querySelector('[data-native-chat-composer-footer]')
    expect(footer).toHaveTextContent('devbox · orca-1687')

    act(() => push?.(line(35)))
    expect(footer).toHaveTextContent(
      'devbox · orca-1687 · ctx 35% · dev@example.com · 5h 42% / 7d 10%'
    )

    act(() => push?.(line(61)))
    expect(screen.getByText(/ctx 61%/)).toBeInTheDocument()
  })

  it('names the local machine the way the rest of the desktop does', () => {
    storeState.repos = [{ id: 'repo-1', connectionId: undefined } as never]
    render(<NativeChatComposerFooter terminalTabId="tab-1" paneKey="tab-1:leaf-1" />)
    expect(document.querySelector('[data-native-chat-composer-footer]')).toHaveTextContent(
      'This computer · orca-1687'
    )
    storeState.repos = [{ id: 'repo-1', connectionId: 'devbox' }]
  })

  it("ignores another pane's report", () => {
    render(<NativeChatComposerFooter terminalTabId="tab-1" paneKey="tab-1:leaf-1" />)
    act(() => push?.({ ...line(35), paneKey: 'tab-2:leaf-1' }))
    expect(document.querySelector('[data-native-chat-composer-footer]')).not.toHaveTextContent(
      'ctx'
    )
  })
})

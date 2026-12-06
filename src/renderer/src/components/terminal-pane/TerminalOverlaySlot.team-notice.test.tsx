/** @vitest-environment happy-dom */
import { act } from 'react'
import { createRoot, type Root } from 'react-dom/client'
import { afterEach, expect, it, vi } from 'vitest'

;(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true

vi.mock('./TerminalPane', () => ({ default: () => <div data-terminal-pane="" /> }))
vi.mock('../../store', () => ({
  useAppStore: Object.assign(() => undefined, {
    getState: () => ({ pendingStartupByTabId: {} })
  })
}))
vi.mock('../team-panel/TeamMemberPaneHeader', () => ({ TeamMemberPaneHeader: () => null }))
vi.mock('./TeamLeadNotice', () => ({
  TeamLeadNotice: (props: { tabId: string; worktreeId: string; isWorktreeActive: boolean }) => (
    <div data-team-lead-notice-probe={JSON.stringify(props)} />
  )
}))

const { TerminalOverlaySlot } = await import('./TerminalOverlaySlot')

let root: Root | null = null
afterEach(() => {
  act(() => root?.unmount())
  document.body.innerHTML = ''
})

// ORCA-717: every terminal tab carries the team notice, which shows itself only over plain Claude.
it("puts the team notice over the tab's terminal, scoped to its tab and worktree", () => {
  const container = document.createElement('div')
  document.body.appendChild(container)
  root = createRoot(container)
  act(() => {
    root!.render(
      <TerminalOverlaySlot
        terminalTabId="tab-7"
        terminalGeneration={0}
        worktreeId="wt-7"
        worktreePath="/wt-7"
        startupCwd={undefined}
        groupId={undefined}
        isWorktreeActive={false}
        isVisible
        isActive
        activityTerminalPortal={null}
        onFocusOwningGroup={undefined}
        consumeSuppressedPtyExit={() => false}
        leaveWorktreeIfEmpty={vi.fn()}
      />
    )
  })

  const probe = container.querySelector('[data-team-lead-notice-probe]')
  expect(JSON.parse(probe?.getAttribute('data-team-lead-notice-probe') ?? 'null')).toEqual({
    tabId: 'tab-7',
    worktreeId: 'wt-7',
    isWorktreeActive: false
  })
  expect(probe?.nextElementSibling?.querySelector('[data-terminal-pane]')).not.toBeNull()
})

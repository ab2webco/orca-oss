// @vitest-environment happy-dom

import { act, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const toast = vi.fn()
vi.mock('sonner', () => ({ toast: (...args: unknown[]) => toast(...args) }))
const openInbox = vi.fn()
vi.mock('./team-sidebar-lead-home', () => ({
  openLeadInbox: (...args: unknown[]) => openInbox(...args)
}))
const app = {
  keybindings: {},
  activeModal: 'none',
  activeView: 'terminal',
  agentStatusByPaneKey: new Map<string, { state: string }>(),
  setSidebarOpen: vi.fn(),
  setActiveView: vi.fn()
}
vi.mock('@/store', () => ({
  useAppStore: Object.assign((pick: (s: unknown) => unknown) => pick(app), {
    getState: () => app
  })
}))
vi.mock('@/components/sidebar/sidebar-team-roster', () => ({
  useSidebarTeamRosterStore: {
    getState: () => ({ model: { lead: { paneKey: 'tab-lead:1', worktreeId: 'wt-lead' } } })
  }
}))
vi.mock('../../../../shared/keybindings', () => ({
  keybindingMatchesAction: (id: string) => id === 'team.answerNeedsYou'
}))

const { useTeamSidebarShortcuts } = await import('./use-team-sidebar-shortcuts')

function pressShortcut(): void {
  window.dispatchEvent(new KeyboardEvent('keydown', { key: 'y' }))
}

/** Bandeja's pending part as it renders: whose questions, whether they are read, and its cards. */
function mountPending(
  lead: string,
  read: 'reading' | 'done',
  question: string | null
): HTMLElement {
  const part = document.createElement('div')
  part.setAttribute('data-team-inbox-part', 'pending')
  part.setAttribute('data-team-inbox-lead', lead)
  part.setAttribute('data-team-inbox-read', read)
  if (question) {
    part.innerHTML = `<article data-needs-you="true"><p>${question}</p><button>Yes</button><button>Not yet</button></article>`
  }
  document.body.append(part)
  return part
}

async function flush(ms: number): Promise<void> {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(ms)
  })
}

// ORCA-1828: the shortcut gave up after 30 frames, so a slow Bandeja read as "Nothing needs you".
describe('Answer Needs You shortcut', () => {
  let unmount: () => void = () => {}
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'requestAnimationFrame'] })
    toast.mockClear()
    openInbox.mockClear()
    unmount = renderHook(() => useTeamSidebarShortcuts()).unmount
  })
  afterEach(() => {
    unmount()
    window.dispatchEvent(new Event('pointerdown'))
    document.body.innerHTML = ''
    vi.useRealTimers()
  })

  it('focuses the first answer of an Inbox that mounts two seconds later', async () => {
    pressShortcut()
    expect(openInbox).toHaveBeenCalledWith(
      { paneKey: 'tab-lead:1', worktreeId: 'wt-lead' },
      'pending'
    )
    await flush(2_000)
    const part = mountPending('wt-lead', 'done', 'Merge ORCA-1700 now?')
    await flush(0)

    expect(document.activeElement).toBe(part.querySelector('button'))
    expect(toast).not.toHaveBeenCalled()
  })

  it('waits while the Inbox is still reading its questions', async () => {
    pressShortcut()
    const part = mountPending('wt-lead', 'reading', null)
    await flush(3_000)
    expect(toast).not.toHaveBeenCalled()

    part.innerHTML = '<article data-needs-you="true"><button>Yes</button></article>'
    part.setAttribute('data-team-inbox-read', 'done')
    await flush(0)

    expect(document.activeElement).toBe(part.querySelector('button'))
    expect(toast).not.toHaveBeenCalled()
  })

  it('says nothing needs you once the read Inbox has no question', async () => {
    pressShortcut()
    mountPending('wt-lead', 'done', null)
    await flush(0)

    expect(toast).toHaveBeenCalledWith('Nothing needs you right now')
    expect(document.activeElement).toBe(document.body)
  })

  it("does not read another lead's Inbox, still on screen, as this lead's", async () => {
    mountPending('wt-other', 'done', null)
    pressShortcut()
    await flush(1_000)
    expect(toast).not.toHaveBeenCalled()

    const part = mountPending('wt-lead', 'done', 'Merge ORCA-1700 now?')
    await flush(0)

    expect(document.activeElement).toBe(part.querySelector('button'))
  })

  it('takes no focus once the person clicks elsewhere', async () => {
    pressShortcut()
    await flush(500)
    window.dispatchEvent(new Event('pointerdown'))
    mountPending('wt-lead', 'done', 'Merge ORCA-1700 now?')
    await flush(0)

    expect(document.activeElement).toBe(document.body)
    expect(toast).not.toHaveBeenCalled()
  })
})

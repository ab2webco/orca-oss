// @vitest-environment happy-dom

import { act, cleanup, render, renderHook } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { GameOwnerQuestionCard } from '@/components/game-inbox/GameOwnerQuestionCard'
import { TeamInboxAgentCard } from '@/components/team-panel/team-panel-inbox-items'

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
  keybindingMatchesAction: (id: string, event: KeyboardEvent) =>
    id === 'team.answerNeedsYou' && event.key === 'y'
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
    part.innerHTML = `<article data-needs-you="true"><p>${question}</p><button data-question-answer>Yes</button><button data-question-answer>Not yet</button></article>`
  }
  document.body.append(part)
  return part
}

/** Bandeja's read pending part holding one real card, as the sidebar renders it. */
function mountCard(card: React.JSX.Element): ReturnType<typeof render> {
  return render(
    <div data-team-inbox-part="pending" data-team-inbox-lead="wt-lead" data-team-inbox-read="done">
      {card}
    </div>
  )
}

const OWNER_QUESTION = {
  id: 'oq_1',
  ticket: 'ORCA-1700',
  question: 'Merge ORCA-1700 now?',
  options: ['Yes', 'Not yet'],
  context: 'https://example.test/pr/41',
  askedAt: '2026-12-28T10:00:00.000Z',
  answer: null
}

const AGENT_QUESTION = {
  paneKey: 'tab-m:1',
  terminalHandle: 'term_m',
  worktreeId: 'wt-m',
  host: { kind: 'local' as const },
  repoName: 'orca',
  worktreeName: 'orca-1700',
  text: 'Run the migration?',
  options: ['Yes', 'No'],
  asker: 'ORCA-1700'
}

/** Counts MutationObservers still observing, so a test sees whether the wait ended. */
function countObservers(): { live: () => number } {
  const observing = new Set<MutationObserver>()
  const Real = globalThis.MutationObserver
  vi.stubGlobal(
    'MutationObserver',
    class extends Real {
      override observe(target: Node, options?: MutationObserverInit): void {
        observing.add(this)
        super.observe(target, options)
      }
      override disconnect(): void {
        observing.delete(this)
        super.disconnect()
      }
    }
  )
  return { live: () => observing.size }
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
    cleanup()
    document.body.innerHTML = ''
    vi.unstubAllGlobals()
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

    part.innerHTML =
      '<article data-needs-you="true"><button data-question-answer>Yes</button></article>'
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

  it('focuses an Inbox that mounts twenty seconds after the press', async () => {
    const observers = countObservers()
    pressShortcut()
    await flush(20_000)
    expect(observers.live()).toBe(1)
    const part = mountPending('wt-lead', 'done', 'Merge ORCA-1700 now?')
    await flush(0)

    expect(document.activeElement).toBe(part.querySelector('button'))
    expect(observers.live()).toBe(0)
  })

  it('ends the wait when the person clicks or types, and when pressed again keeps one wait', async () => {
    const observers = countObservers()
    pressShortcut()
    window.dispatchEvent(new Event('pointerdown'))
    expect(observers.live()).toBe(0)

    pressShortcut()
    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'a' }))
    expect(observers.live()).toBe(0)

    pressShortcut()
    pressShortcut()
    expect(observers.live()).toBe(1)
    mountPending('wt-lead', 'done', null)
    await flush(0)
    expect(toast).toHaveBeenCalledTimes(1)
    expect(observers.live()).toBe(0)
  })

  it("focuses a question's first option, not the link its context renders as a button", async () => {
    const { container: card } = mountCard(
      <GameOwnerQuestionCard question={OWNER_QUESTION} needsYou onAnswer={vi.fn()} />
    )
    pressShortcut()
    await flush(0)

    expect(document.activeElement?.textContent).toBe('Yes')
    expect(card.querySelector('button')?.textContent).toBe('https://example.test/pr/41')
  })

  it('focuses Answer on a linked question with no options', async () => {
    mountCard(
      <GameOwnerQuestionCard
        question={{ ...OWNER_QUESTION, options: [] }}
        needsYou
        onAnswer={vi.fn()}
      />
    )
    pressShortcut()
    await flush(0)

    expect(document.activeElement?.textContent).toBe('Answer')
  })

  it("focuses an agent's first option, or its terminal when no option answers it", async () => {
    const answerable = mountCard(
      <TeamInboxAgentCard question={AGENT_QUESTION} onOpen={vi.fn()} onAnswer={() => true} />
    )
    pressShortcut()
    await flush(0)
    expect(document.activeElement?.textContent).toBe('Yes')

    answerable.unmount()
    mountCard(<TeamInboxAgentCard question={AGENT_QUESTION} onOpen={vi.fn()} onAnswer={null} />)
    pressShortcut()
    await flush(0)
    expect(document.activeElement?.textContent).toBe('Open terminal')
  })
})

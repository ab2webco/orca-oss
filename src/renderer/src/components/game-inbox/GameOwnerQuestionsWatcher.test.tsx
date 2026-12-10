// @vitest-environment happy-dom

import { cleanup, render, waitFor } from '@testing-library/react'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { useAppStore } from '@/store'
import { useGameInboxAppState } from './game-inbox-app-state'
import { useTeamSidebarStore } from '@/components/team-sidebar/team-sidebar-store'
import { GameOwnerQuestionsWatcher } from './GameOwnerQuestionsWatcher'

const activate = vi.hoisted(() => vi.fn())
vi.mock('@/lib/worktree-activation', () => ({ activateAndRevealWorktree: activate }))
const lead = vi.hoisted(() => ({ now: null as { paneKey: string; worktreeId: string } | null }))
vi.mock('@/components/team-panel/use-team-panel-model', async (importOriginal) => ({
  ...(await importOriginal<object>()),
  teamPanelLeadNow: () => lead.now
}))

const question = (id: string) => ({
  id,
  ticket: 'ORCA-12',
  question: `Question ${id}?`,
  options: [],
  context: null,
  askedAt: '2026-11-01T10:00:00.000Z',
  answer: null
})

let projects: { repoId: string; repoName: string; worktreeId: string; questions: unknown[] }[] = []
let pushChange: (() => void) | null = null
let openInbox:
  | ((target: { environmentId: string | null; worktreeId: string | null }) => void)
  | null = null
const call = vi.fn(async (args: { method: string }) => ({
  id: 'r',
  ok: true,
  result: args.method === 'game.ownerQuestionsAll' ? { projects } : {},
  _meta: { runtimeId: 'rt' }
}))
const dispatch = vi.fn(async () => ({ delivered: true }))
const setBadgeCount = vi.fn(async () => undefined)

beforeEach(() => {
  lead.now = null
  useTeamSidebarStore.setState({ selection: null, homeFocus: null })
  projects = []
  call.mockClear()
  dispatch.mockClear()
  setBadgeCount.mockClear()
  useAppStore.setState({ activeWorktreeId: 'active::/w', activeWorkspaceExecutionHostId: null })
  Object.defineProperty(window, 'api', {
    configurable: true,
    value: {
      runtime: {
        call,
        onGameOwnerQuestionsChanged: (callback: () => void) => {
          pushChange = callback
          return () => {
            pushChange = null
          }
        }
      },
      notifications: {
        dispatch,
        setBadgeCount,
        onOpenGameInbox: (callback: typeof openInbox) => {
          openInbox = callback
          return () => {
            openInbox = null
          }
        }
      }
    }
  })
})

afterEach(() => {
  cleanup()
  useAppStore.setState(useAppStore.getInitialState(), true)
  useGameInboxAppState.setState({ hosts: [] })
  useTeamSidebarStore.setState({ view: null })
  activate.mockClear()
  Reflect.deleteProperty(window, 'api')
})

describe('GameOwnerQuestionsWatcher', () => {
  it('counts questions already open on the dock without announcing them', async () => {
    projects = [
      { repoId: 'r1', repoName: 'orca', worktreeId: 'r1::/w', questions: [question('oq_1')] }
    ]
    render(<GameOwnerQuestionsWatcher />)

    await waitFor(() => expect(setBadgeCount).toHaveBeenLastCalledWith(1))
    expect(dispatch).not.toHaveBeenCalled()
  })

  // Why the Team panel: the Inbox tab replaced the sidebar entry and its Sheet (ORCA-1072).
  it('announces a question asked in another project and opens Needs you on click', async () => {
    render(<GameOwnerQuestionsWatcher />)
    await waitFor(() => expect(setBadgeCount).toHaveBeenLastCalledWith(0))

    projects = [
      { repoId: 'r1', repoName: 'orca', worktreeId: 'r1::/w', questions: [question('oq_2')] }
    ]
    pushChange?.()

    await waitFor(() =>
      expect(dispatch).toHaveBeenCalledWith({
        source: 'game-owner-question',
        notificationId: 'game-owner-question:oq_2',
        repoLabel: 'orca',
        ownerQuestion: 'Question oq_2?',
        isActiveWorktree: false,
        gameInbox: { environmentId: null, worktreeId: 'r1::/w' }
      })
    )
    expect(setBadgeCount).toHaveBeenLastCalledWith(1)

    // ORCA-1652: with a team shown, the lead's Home opens on Needs you, which lists other projects too.
    lead.now = { paneKey: 'pane-lead', worktreeId: 'active::/w' }
    useAppStore.setState({ rightSidebarOpen: false, rightSidebarTab: 'explorer' })
    openInbox?.({ environmentId: null, worktreeId: 'r1::/w' })

    expect(useAppStore.getState().rightSidebarOpen).toBe(true)
    expect(useAppStore.getState().rightSidebarTab).toBe('agent')
    expect(useTeamSidebarStore.getState().selection).toMatchObject({ kind: 'lead' })
    expect(useTeamSidebarStore.getState().homeFocus?.target).toBe('needs-you')
  })

  // Why: full-page views suppress the right sidebar, and the Sheet used to open over them.
  it('leaves a full-page view for Needs you when the question has no workspace to open', async () => {
    render(<GameOwnerQuestionsWatcher />)
    await waitFor(() => expect(setBadgeCount).toHaveBeenLastCalledWith(0))

    useAppStore.setState({ activeView: 'settings', rightSidebarOpen: false })
    openInbox?.({ environmentId: null, worktreeId: null })

    expect(useAppStore.getState().activeView).toBe('terminal')
    expect(useAppStore.getState().sidebarOpen).toBe(true)
    expect(useTeamSidebarStore.getState().view).toBe('team')
  })

  // ORCA-1652: Needs you, at the top of the Team view, is the one home of an open question.
  it("opens the question's project on the Team view, where Needs you shows it", async () => {
    render(<GameOwnerQuestionsWatcher />)
    await waitFor(() => expect(setBadgeCount).toHaveBeenLastCalledWith(0))

    useAppStore.setState({
      activeView: 'tasks',
      sidebarOpen: false,
      rightSidebarOpen: false,
      getKnownWorktreeById: (id: string) => (id === 'r1::/w' ? ({ id } as never) : undefined)
    })
    useTeamSidebarStore.setState({ view: 'workspaces' })
    openInbox?.({ environmentId: null, worktreeId: 'r1::/w' })

    expect(activate).toHaveBeenCalledWith('r1::/w', undefined)
    expect(useAppStore.getState().activeView).toBe('terminal')
    expect(useAppStore.getState().sidebarOpen).toBe(true)
    expect(useTeamSidebarStore.getState().view).toBe('team')
    expect(useAppStore.getState().rightSidebarTab).not.toBe('team')
  })
})

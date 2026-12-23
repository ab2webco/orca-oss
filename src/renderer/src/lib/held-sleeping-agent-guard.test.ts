import { afterEach, describe, expect, it } from 'vitest'
import { useAppStore } from '@/store'
import { resumeSleepingAgentSessionsForWorktree as workspaceSweep } from '@/lib/agent-session/resume/resume-sleeping-agent-session'
import { isPaneSpawnDeferred } from '@/components/terminal-pane/session-restore/spawn-deferral/pane-spawn-deferral-registry'
import type { SleepingAgentSessionRecord } from '../../../shared/agent-session-resume'
import type { WorkspaceSessionState } from '../../../shared/workspace-session-state-types'
import { makePaneKey } from '../../../shared/stable-pane-id'

const PATH = '/work/app'
const WORKTREE = `repo::${PATH}`
const LEAF = '11111111-1111-4111-8111-111111111111'

const initialAppStoreState = useAppStore.getState()

afterEach(() => {
  useAppStore.setState(initialAppStoreState, true)
})

function sleeping(
  tabId: string,
  conversation: string,
  overrides: Partial<SleepingAgentSessionRecord> = {}
): SleepingAgentSessionRecord {
  return {
    paneKey: makePaneKey(tabId, LEAF),
    tabId,
    worktreeId: WORKTREE,
    agent: 'claude',
    providerSession: { key: 'session_id', id: conversation },
    prompt: 'keep going',
    state: 'working',
    capturedAt: 2_000_000,
    updatedAt: 1_000_000,
    connectionId: null,
    origin: 'live',
    ...overrides
  }
}

function hydrate(records: SleepingAgentSessionRecord[]): void {
  useAppStore.setState({
    repos: [{ id: 'repo', path: PATH, displayName: 'app', badgeColor: 'blue', addedAt: 1 }],
    worktreesByRepo: {
      repo: [
        {
          id: WORKTREE,
          repoId: 'repo',
          path: PATH,
          displayName: 'main',
          branch: 'refs/heads/main',
          head: 'abc',
          isBare: false,
          isMainWorktree: true
        }
      ]
    },
    activeRepoId: 'repo',
    activeWorktreeId: WORKTREE
  } as never)
  useAppStore.getState().hydrateWorkspaceSession({
    activeRepoId: 'repo',
    activeWorktreeId: WORKTREE,
    activeTabId: null,
    tabsByWorktree: {},
    terminalLayoutsByTabId: {},
    sleepingAgentSessionsByPaneKey: Object.fromEntries(records.map((one) => [one.paneKey, one]))
  } as WorkspaceSessionState)
}

function resumedConversations(): string[] {
  return Object.values(useAppStore.getState().pendingStartupByTabId)
    .map((startup) => (startup.resumeProviderSession as { id?: string } | undefined)?.id ?? '')
    .sort()
}

describe('held sleeping agents stay deferred panes to the workspace resume sweep (ORCA-1808)', () => {
  it('holds each held record from hydration on and lets a by-hand release through', () => {
    const held = sleeping('held-tab', 'held-conversation', { automaticResumeHeld: true })
    const ordinary = sleeping('ordinary-tab', 'ordinary-conversation')
    hydrate([held, ordinary])

    expect(isPaneSpawnDeferred(held.paneKey)).toBe(true)
    expect(isPaneSpawnDeferred(ordinary.paneKey)).toBe(false)
    expect(workspaceSweep(WORKTREE)).toBe(1)
    expect(resumedConversations()).toEqual(['ordinary-conversation'])
    expect(useAppStore.getState().sleepingAgentSessionsByPaneKey[held.paneKey]).toBe(held)

    const { automaticResumeHeld: _released, ...released } = held
    useAppStore.setState((state) => ({
      sleepingAgentSessionsByPaneKey: {
        ...state.sleepingAgentSessionsByPaneKey,
        [held.paneKey]: released
      }
    }))

    expect(isPaneSpawnDeferred(held.paneKey)).toBe(false)
  })

  it('drops a held copy that would outrank and clear an ordinary record of the same conversation', () => {
    const ordinary = sleeping('ordinary-tab', 'shared-conversation')
    // Why newer: the sweep keeps the newest record of a conversation and clears the rest.
    const held = sleeping('held-tab', 'shared-conversation', {
      automaticResumeHeld: true,
      capturedAt: 3_000_000,
      updatedAt: 2_000_000
    })
    hydrate([ordinary, held])

    expect(useAppStore.getState().sleepingAgentSessionsByPaneKey[ordinary.paneKey]).toBe(ordinary)
    expect(workspaceSweep(WORKTREE)).toBe(1)
    expect(resumedConversations()).toEqual(['shared-conversation'])
    expect(useAppStore.getState().sleepingAgentSessionsByPaneKey[held.paneKey]).toBeUndefined()
  })
})

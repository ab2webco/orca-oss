import { afterEach, describe, expect, it } from 'vitest'
import { useAppStore } from '@/store'
import { resumeSleepingAgentSessionsForWorktree as activationSweep } from '@/lib/resume-sleeping-agent-session'
import { resumeSleepingAgentSessionsForWorktree as workspaceSweep } from '@/lib/agent-session/resume/resume-sleeping-agent-session'
import { fetchWorkspaceSessionWithRuntimeHostOwners } from '@/lib/workspace-session-host-persistence'
import type { SleepingAgentSessionRecord } from '../../../shared/agent-session-resume'
import type { ExecutionHostId } from '../../../shared/execution-host'
import type { WorkspaceSessionState } from '../../../shared/workspace-session-state-types'
import { makePaneKey } from '../../../shared/stable-pane-id'
import { sleepingAgentSessionsByPaneKeySchema } from '../../../shared/workspace-session-sleeping-agents'
import type { StoreOwnedPersistedState } from '../../../main/persistence/loading-store/store-owned-state'
import { repairPairedHostRepoRecords } from '../../../main/persistence/tracking-repos/paired-host-repo-repair'

const PATH = '/work/app'
const ENVIRONMENTS = [{ id: 'env-paired', name: 'paired' }]
const MAIN = `stale::${PATH}`
const FEATURE = `stale::${PATH}-feature`
const TWIN_MAIN = `twin::${PATH}`
const LEAF = '11111111-1111-4111-8111-111111111111'

const initialAppStoreState = useAppStore.getState()

afterEach(() => {
  useAppStore.setState(initialAppStoreState, true)
})

function sleeping(tabId: string, worktreeId: string): SleepingAgentSessionRecord {
  return {
    paneKey: makePaneKey(tabId, LEAF),
    tabId,
    worktreeId,
    agent: 'claude',
    providerSession: { key: 'session_id', id: `session-${tabId}` },
    prompt: 'keep going',
    state: 'working',
    capturedAt: 2_000_000,
    updatedAt: 1_000_000,
    connectionId: null,
    origin: 'live'
  }
}

function byPaneKey(
  records: SleepingAgentSessionRecord[]
): Record<string, SleepingAgentSessionRecord> {
  return Object.fromEntries(records.map((record) => [record.paneKey, record]))
}

const TABLESS = ['gone-1', 'gone-2', 'gone-3'].map((tab) => sleeping(tab, MAIN))
const TABLESS_FEATURE = sleeping('gone-4', FEATURE)
const TABBED = ['kept-1', 'kept-2', 'kept-3'].map((tab) => sleeping(tab, MAIN))
// The twin's own record: already this computer's, with a tab but no pane, so activation resumes it.
const CONTROL = sleeping('twin-tab', TWIN_MAIN)
const MOVED = [...TABLESS, TABLESS_FEATURE, ...TABBED]

function tab(id: string, worktreeId: string, ptyId: string | null): Record<string, unknown> {
  return { id, ptyId, worktreeId, title: 'claude', sortOrder: 0, createdAt: 1 }
}

/** The measured shape: a paired-host stamp, a local twin at the same path, the tabs already local
 *  and the sleeping records only in the paired host's store. */
function measuredState(): StoreOwnedPersistedState {
  const repo = (id: string, executionHostId?: string) => ({
    id,
    path: PATH,
    displayName: 'app',
    badgeColor: 'blue',
    addedAt: 1,
    kind: 'git',
    ...(executionHostId ? { executionHostId } : {})
  })
  return {
    repos: [repo('stale', 'runtime:paired'), repo('twin')],
    worktreeMeta: {
      [MAIN]: { displayName: 'main', hostId: 'local' },
      [TWIN_MAIN]: { displayName: 'main', hostId: 'local' }
    },
    worktreeLineageById: {},
    workspaceLineageByChildKey: {},
    settings: {},
    sparsePresetsByRepo: {},
    automations: [],
    workspaceSession: {
      activeRepoId: 'stale',
      activeWorktreeId: MAIN,
      tabsByWorktree: {
        [MAIN]: TABBED.map((record) => tab(record.tabId!, MAIN, `pty-${record.tabId}`)),
        [TWIN_MAIN]: [tab(CONTROL.tabId!, TWIN_MAIN, null)]
      },
      terminalLayoutsByTabId: Object.fromEntries(
        TABBED.map((record) => [
          record.tabId,
          {
            root: { type: 'leaf', leafId: LEAF },
            activeLeafId: LEAF,
            expandedLeafId: null,
            ptyIdsByLeafId: { [LEAF]: `pty-${record.tabId}` }
          }
        ])
      ),
      sleepingAgentSessionsByPaneKey: byPaneKey([CONTROL])
    },
    workspaceSessionsByHostId: {
      'runtime:paired': {
        activeRepoId: null,
        activeWorktreeId: null,
        tabsByWorktree: {},
        sleepingAgentSessionsByPaneKey: byPaneKey(MOVED)
      }
    }
  } as unknown as StoreOwnedPersistedState
}

/** Loads the repaired file the way boot does, then opens its main checkout. */
async function openAfterStart(state: StoreOwnedPersistedState): Promise<void> {
  const sessions = state.workspaceSessionsByHostId ?? {}
  const { session } = await fetchWorkspaceSessionWithRuntimeHostOwners(
    {
      get: async (hostId?: ExecutionHostId): Promise<WorkspaceSessionState> =>
        hostId
          ? (sessions[hostId] ?? ({ tabsByWorktree: {} } as unknown as WorkspaceSessionState))
          : state.workspaceSession
    },
    state.repos,
    ENVIRONMENTS.map((one) => `runtime:${one.id}` as ExecutionHostId)
  )
  const worktree = (id: string, path: string, isMainWorktree: boolean) => ({
    id,
    repoId: 'stale',
    path,
    displayName: 'main',
    branch: 'refs/heads/main',
    head: 'abc',
    isBare: false,
    isMainWorktree
  })
  useAppStore.setState({
    repos: state.repos,
    worktreesByRepo: {
      stale: [worktree(MAIN, PATH, true), worktree(FEATURE, `${PATH}-feature`, false)]
    },
    activeRepoId: 'stale',
    activeWorktreeId: MAIN,
    tabsByWorktree: session.tabsByWorktree,
    terminalLayoutsByTabId: session.terminalLayoutsByTabId ?? {},
    sleepingAgentSessionsByPaneKey: session.sleepingAgentSessionsByPaneKey ?? {}
  } as never)
}

function resumedSessionIds(): string[] {
  return Object.values(useAppStore.getState().pendingStartupByTabId)
    .map((startup) => (startup.resumeProviderSession as { id?: string } | undefined)?.id ?? '')
    .sort()
}

describe('a project the paired-host repair restores starts none of its moved agents (ORCA-1808)', () => {
  it.each([
    ['activation sweep', activationSweep],
    ['workspace sweep', workspaceSweep]
  ])('the %s resumes only the ordinary record and keeps every moved one', async (_label, sweep) => {
    const state = measuredState()
    expect(repairPairedHostRepoRecords(state, ENVIRONMENTS, new Set(['stale']))).toBe(true)
    await openAfterStart(state)

    const launched = sweep(MAIN) + sweep(FEATURE)

    expect(resumedSessionIds()).toEqual([CONTROL.providerSession.id])
    expect(launched).toBe(1)
    const kept = useAppStore.getState().sleepingAgentSessionsByPaneKey
    for (const record of MOVED) {
      expect(kept[record.paneKey]).toMatchObject({ worktreeId: record.worktreeId })
    }
  })

  it('keeps holding them on the second start, and holds only what it moved', async () => {
    const state = measuredState()
    repairPairedHostRepoRecords(state, ENVIRONMENTS, new Set(['stale']))

    expect(repairPairedHostRepoRecords(state, ENVIRONMENTS, new Set(['stale']))).toBe(false)

    // Why parse: the next start reads the hold back through the file's schema.
    const records =
      sleepingAgentSessionsByPaneKeySchema.parse(
        state.workspaceSession.sleepingAgentSessionsByPaneKey
      ) ?? {}
    expect(MOVED.every((record) => records[record.paneKey]?.automaticResumeHeld)).toBe(true)
    expect(records[CONTROL.paneKey]).toMatchObject({ worktreeId: MAIN })
    expect(records[CONTROL.paneKey]).not.toHaveProperty('automaticResumeHeld')
  })
})

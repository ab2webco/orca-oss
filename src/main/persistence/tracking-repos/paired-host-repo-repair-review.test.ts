import { describe, expect, it } from 'vitest'
import type { StoreOwnedPersistedState } from '../loading-store/store-owned-state'
import type { ExecutionHostId } from '../../../shared/execution-host'
import type { WorkspaceSessionState } from '../../../shared/workspace-session-state-types'
import { fetchWorkspaceSessionWithRuntimeHostOwners } from '../../../renderer/src/lib/workspace-session-host-persistence'
import { relinkStaleHostRepos, repairPairedHostRepoRecords } from './paired-host-repo-repair'

const PATH = '/Users/ava/Projects/miku-bot'
const REMOTE = { canonicalKey: 'github.com/ava/miku-bot', remoteName: 'origin', remoteUrl: 'x' }
const KOOMBEA_ID = '46247b2e-331c-42a8-af2c-af8d81688974'
const BY_ID = `runtime:${KOOMBEA_ID}` as const
const ENVIRONMENTS = [{ id: KOOMBEA_ID, name: 'koombea' }]
const MAIN = `stale::${PATH}`

function repo(id: string, executionHostId?: string): Record<string, unknown> {
  return {
    id,
    path: PATH,
    displayName: 'miku-bot',
    badgeColor: 'blue',
    addedAt: 1,
    kind: 'git',
    gitRemoteIdentity: REMOTE,
    ...(executionHostId ? { executionHostId } : {})
  }
}

function stateOf(overrides: Record<string, unknown>): StoreOwnedPersistedState {
  return {
    repos: [],
    worktreeMeta: {},
    worktreeLineageById: {},
    workspaceLineageByChildKey: {},
    workspaceSession: { activeRepoId: null, activeWorktreeId: null, tabsByWorktree: {} },
    settings: {},
    sparsePresetsByRepo: {},
    automations: [],
    ...overrides
  } as unknown as StoreOwnedPersistedState
}

function hostSession(tabs: Record<string, string>): Record<string, unknown> {
  return {
    activeRepoId: null,
    activeWorktreeId: null,
    tabsByWorktree: Object.fromEntries(
      Object.entries(tabs).map(([worktreeId, tab]) => [worktreeId, [{ id: tab, worktreeId }]])
    ),
    terminalLayoutsByTabId: Object.fromEntries(
      Object.values(tabs).map((tab) => [tab, { root: null }])
    ),
    sleepingAgentSessionsByPaneKey: Object.fromEntries(
      Object.entries(tabs).map(([worktreeId, tab]) => [
        `${tab}:1`,
        { worktreeId, provider: 'claude', sessionId: tab }
      ])
    )
  }
}

async function bootOwners(state: StoreOwnedPersistedState): Promise<Record<string, string>> {
  const sessions = state.workspaceSessionsByHostId ?? {}
  const read = await fetchWorkspaceSessionWithRuntimeHostOwners(
    {
      get: async (hostId?: ExecutionHostId): Promise<WorkspaceSessionState> =>
        hostId
          ? (sessions[hostId] ?? ({ tabsByWorktree: {} } as unknown as WorkspaceSessionState))
          : state.workspaceSession
    },
    state.repos,
    Object.keys(sessions) as ExecutionHostId[]
  )
  return read.runtimeHostIdByWorkspaceSessionKey
}

describe("a restored project's sessions come back to this computer (ORCA-1808)", () => {
  function relabelledState(): StoreOwnedPersistedState {
    return stateOf({
      repos: [repo('stale', 'runtime:koombea'), { ...repo('remote-only', BY_ID), path: '/srv/x' }],
      worktreeMeta: { [MAIN]: { displayName: 'main', hostId: 'local' } },
      workspaceSession: {
        activeRepoId: 'stale',
        activeWorktreeId: MAIN,
        tabsByWorktree: { [MAIN]: [{ id: 'local-tab', worktreeId: MAIN }] },
        terminalLayoutsByTabId: { 'local-tab': { root: null } }
      },
      workspaceSessionsByHostId: {
        'runtime:koombea': hostSession({ [MAIN]: 'lead-tab', 'remote-only::/srv/x': 'host-tab' }),
        [BY_ID]: hostSession({ [`${MAIN}/wt`]: 'wt-tab' })
      }
    })
  }

  it.each([
    ['the name-to-id step runs in the same pass', ENVIRONMENTS, BY_ID],
    ['no saved environment carries the name', [], 'runtime:koombea']
  ])(
    "moves its tabs out of every paired-host store into this computer's when %s",
    async (_label, environments, hostKeyLeft) => {
      const state = relabelledState()

      expect(repairPairedHostRepoRecords(state, environments, new Set(['stale']))).toBe(true)

      const local = state.workspaceSession
      expect(local.tabsByWorktree[MAIN].map((tab) => tab.id)).toEqual(['local-tab', 'lead-tab'])
      expect(local.tabsByWorktree[`${MAIN}/wt`].map((tab) => tab.id)).toEqual(['wt-tab'])
      expect(Object.keys(local.terminalLayoutsByTabId).sort()).toEqual([
        'lead-tab',
        'local-tab',
        'wt-tab'
      ])
      expect(Object.keys(local.sleepingAgentSessionsByPaneKey ?? {}).sort()).toEqual([
        'lead-tab:1',
        'wt-tab:1'
      ])
      const stores = state.workspaceSessionsByHostId!
      for (const store of Object.values(stores)) {
        expect(JSON.stringify(store)).not.toContain('stale::')
      }
      expect(Object.keys(stores[hostKeyLeft as ExecutionHostId]!.tabsByWorktree)).toContain(
        'remote-only::/srv/x'
      )
      const owners = await bootOwners(state)
      expect(Object.keys(owners).filter((key) => key.includes('stale::'))).toEqual([])
      expect(owners['remote-only::/srv/x']).toBe(hostKeyLeft)

      const once = structuredClone(state)
      expect(repairPairedHostRepoRecords(state, environments, new Set(['stale']))).toBe(false)
      expect(state).toEqual(once)
    }
  )
})

describe('absorbing a local twin (ORCA-1808)', () => {
  it('moves its automations to the record that survives', () => {
    const twinWorkspace = `fresh::${PATH}`
    const state = stateOf({
      repos: [repo('stale', 'runtime:koombea'), repo('fresh', 'local')],
      worktreeMeta: {
        [MAIN]: { displayName: 'main', hostId: 'local' },
        [twinWorkspace]: { displayName: 'main', hostId: 'local' }
      },
      automations: [
        {
          id: 'nightly',
          projectId: 'fresh',
          workspaceId: twinWorkspace,
          runContext: {
            kind: 'workspace-run',
            projectId: 'github.com/ava/miku-bot',
            hostId: 'local',
            projectHostSetupId: 'fresh',
            repoId: 'fresh',
            path: PATH
          }
        },
        { id: 'other', projectId: 'elsewhere', workspaceId: null, runContext: null }
      ]
    })

    repairPairedHostRepoRecords(state, ENVIRONMENTS, new Set(['stale']))

    expect(state.automations[0]).toMatchObject({
      projectId: 'stale',
      workspaceId: MAIN,
      runContext: { repoId: 'stale', projectHostSetupId: 'stale', path: PATH }
    })
    expect(state.automations[1]).toMatchObject({ projectId: 'elsewhere', workspaceId: null })
  })

  it('folds two relabelled records at one path into one local record, losing neither', () => {
    const second = `again::${PATH}`
    const state = stateOf({
      repos: [repo('stale', 'runtime:koombea'), repo('again', BY_ID)],
      worktreeMeta: {
        [MAIN]: { displayName: 'main', hostId: 'local' },
        [second]: { displayName: 'main', hostId: 'local' }
      },
      settings: {
        orchestratorGameProjects: { stale: { leadLabel: 'Sonic' }, again: { autostart: true } }
      },
      workspaceSession: {
        activeRepoId: null,
        activeWorktreeId: null,
        tabsByWorktree: {
          [MAIN]: [{ id: 'one', worktreeId: MAIN }],
          [second]: [{ id: 'two', worktreeId: second }]
        }
      }
    })

    repairPairedHostRepoRecords(state, ENVIRONMENTS, new Set(['stale', 'again']))

    const local = state.repos.filter((one) => one.executionHostId === undefined)
    expect(local).toHaveLength(1)
    expect(state.repos).toHaveLength(1)
    const id = local[0].id
    expect(Object.keys(state.worktreeMeta)).toEqual([`${id}::${PATH}`])
    expect(
      state.workspaceSession.tabsByWorktree[`${id}::${PATH}`].map((tab) => tab.id).sort()
    ).toEqual(['one', 'two'])
    expect(state.settings.orchestratorGameProjects).toEqual({
      [id]: { leadLabel: 'Sonic', autostart: true }
    })
  })
})

describe('relinkStaleHostRepos leaves what it cannot be sure of (ORCA-1808)', () => {
  it('moves nothing when two catalog entries share the path and remote', () => {
    const state = stateOf({
      repos: [repo('old', BY_ID)],
      worktreeMeta: { [`old::${PATH}/wt`]: { displayName: 'kept', hostId: BY_ID } }
    })
    const before = structuredClone(state)

    const result = relinkStaleHostRepos(state, BY_ID, [
      { id: 'one', path: PATH, canonicalKey: REMOTE.canonicalKey },
      { id: 'two', path: PATH, canonicalKey: REMOTE.canonicalKey }
    ])

    expect(result).toEqual({ changed: false, unlinkedRepoIds: ['old'] })
    expect(state).toEqual(before)
  })

  it("does not re-link onto an id this computer's own record carries", () => {
    const state = stateOf({
      repos: [repo('old', BY_ID), repo('shared')],
      worktreeMeta: {
        [`old::${PATH}/wt`]: { displayName: 'paired', hostId: BY_ID },
        [`shared::${PATH}`]: { displayName: 'main', hostId: 'local' }
      },
      settings: { orchestratorGameProjects: { old: { leadLabel: 'Paired' } } }
    })
    const before = structuredClone(state)

    const result = relinkStaleHostRepos(state, BY_ID, [
      { id: 'shared', path: PATH, canonicalKey: REMOTE.canonicalKey }
    ])

    expect(result).toEqual({ changed: false, unlinkedRepoIds: ['old'] })
    expect(state).toEqual(before)
  })
})

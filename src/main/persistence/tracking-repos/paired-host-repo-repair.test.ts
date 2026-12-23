import { describe, expect, it } from 'vitest'
import type { StoreOwnedPersistedState } from '../loading-store/store-owned-state'
import {
  relinkStaleHostRepos,
  repairPairedHostRepoRecords,
  repoHasLocalCheckout
} from './paired-host-repo-repair'

const PATH = '/Users/ava/Projects/miku-bot'
const REMOTE = { canonicalKey: 'github.com/ava/miku-bot', remoteName: 'origin', remoteUrl: 'x' }
const KOOMBEA_ID = '46247b2e-331c-42a8-af2c-af8d81688974'
const ENVIRONMENTS = [
  { id: KOOMBEA_ID, name: 'koombea' },
  { id: 'e71feefe', name: 'imac' }
]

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
    ...overrides
  } as unknown as StoreOwnedPersistedState
}

describe('repairPairedHostRepoRecords (ORCA-1808)', () => {
  it("returns a record stamped with a paired host's name to local when this computer runs its workspaces", () => {
    const state = stateOf({
      repos: [
        repo('stale', 'runtime:koombea'),
        repo('fresh', 'local'),
        repo('host', `runtime:${KOOMBEA_ID}`)
      ],
      worktreeMeta: {
        [`stale::${PATH}`]: { displayName: 'main', hostId: 'local' },
        [`fresh::${PATH}/wt`]: { displayName: 'new one', hostId: 'local' }
      },
      settings: {
        orchestratorGameProjects: { stale: { leadLabel: 'Sonic' }, fresh: { autostart: true } }
      }
    })

    expect(repairPairedHostRepoRecords(state, ENVIRONMENTS, new Set(['stale']))).toBe(true)

    expect(state.repos.map((one) => [one.id, one.executionHostId])).toEqual([
      ['stale', undefined],
      ['host', `runtime:${KOOMBEA_ID}`]
    ])
    expect(Object.keys(state.worktreeMeta).sort()).toEqual([`stale::${PATH}`, `stale::${PATH}/wt`])
    expect(state.settings.orchestratorGameProjects).toEqual({
      stale: { leadLabel: 'Sonic', autostart: true }
    })
  })

  it("gives a record stamped with an environment's name that environment's id", () => {
    const state = stateOf({ repos: [repo('remote-only', 'runtime:koombea')] })

    expect(repairPairedHostRepoRecords(state, ENVIRONMENTS, new Set())).toBe(true)

    expect(state.repos[0].executionHostId).toBe(`runtime:${KOOMBEA_ID}`)
  })

  it('leaves a name that no saved environment, or more than one, carries', () => {
    const state = stateOf({ repos: [repo('a', 'runtime:koombea'), repo('b', 'runtime:gone')] })
    const twins = [...ENVIRONMENTS, { id: 'other', name: 'koombea' }]

    expect(repairPairedHostRepoRecords(state, twins, new Set())).toBe(false)

    expect(state.repos.map((one) => one.executionHostId)).toEqual([
      'runtime:koombea',
      'runtime:gone'
    ])
  })
})

describe('relinkStaleHostRepos (ORCA-1808)', () => {
  const HOST = `runtime:${KOOMBEA_ID}` as const

  it('re-keys a record the host no longer lists to its one match by remote and path, never to a local twin', () => {
    const state = stateOf({
      repos: [repo('old', HOST), repo('local-twin')],
      worktreeMeta: { [`old::${PATH}/wt`]: { displayName: 'kept', hostId: HOST } }
    })

    const result = relinkStaleHostRepos(state, HOST, [
      { id: 'new', path: PATH, canonicalKey: REMOTE.canonicalKey }
    ])

    expect(result).toEqual({ changed: true, unlinkedRepoIds: [] })
    expect(state.repos.map((one) => [one.id, one.executionHostId])).toEqual([
      ['new', HOST],
      ['local-twin', undefined]
    ])
    expect(state.worktreeMeta[`new::${PATH}/wt`]).toMatchObject({ displayName: 'kept' })
  })

  it('never moves a record with local evidence and reports one with no single match', () => {
    const state = stateOf({
      repos: [repo('mine', HOST), repo('ghost', HOST)],
      worktreeMeta: { [`mine::${PATH}`]: { displayName: 'main', hostId: 'local' } }
    })
    state.repos[1] = { ...state.repos[1], path: '/elsewhere' }

    const result = relinkStaleHostRepos(state, HOST, [
      { id: 'new', path: PATH, canonicalKey: REMOTE.canonicalKey }
    ])

    expect(result).toEqual({ changed: false, unlinkedRepoIds: ['ghost'] })
    expect(state.repos.map((one) => one.id)).toEqual(['mine', 'ghost'])
    expect(repoHasLocalCheckout(state.worktreeMeta, state.repos[0])).toBe(true)
  })

  it('merges sessions when the re-linked record and the listed one share a checkout', () => {
    const state = stateOf({
      repos: [repo('old', HOST), repo('new', HOST)],
      worktreeMeta: {
        [`old::${PATH}`]: { displayName: 'main', hostId: HOST },
        [`new::${PATH}`]: { displayName: 'main', hostId: HOST }
      },
      workspaceSessionsByHostId: {
        [HOST]: {
          activeRepoId: 'old',
          activeWorktreeId: `old::${PATH}`,
          tabsByWorktree: {
            [`old::${PATH}`]: [{ id: 'old-tab', worktreeId: `old::${PATH}` }],
            [`new::${PATH}`]: [{ id: 'new-tab', worktreeId: `new::${PATH}` }]
          },
          terminalLayoutsByTabId: {}
        }
      }
    })

    relinkStaleHostRepos(state, HOST, [
      { id: 'new', path: PATH, canonicalKey: REMOTE.canonicalKey }
    ])

    const session = state.workspaceSessionsByHostId![HOST]!
    expect(session.tabsByWorktree[`new::${PATH}`].map((tab) => tab.id)).toEqual([
      'new-tab',
      'old-tab'
    ])
    expect(Object.keys(session.tabsByWorktree)).toEqual([`new::${PATH}`])
    expect(session.activeWorktreeId).toBe(`new::${PATH}`)
    expect(session.activeRepoId).toBe('new')
    expect(Object.keys(state.worktreeMeta)).toEqual([`new::${PATH}`])
  })
})

describe("repairPairedHostRepoRecords keeps both records' sessions and changes nothing it is unsure of (ORCA-1808)", () => {
  const MAIN = `stale::${PATH}`
  const TWIN = `fresh::${PATH}`

  function collidingState(): StoreOwnedPersistedState {
    return stateOf({
      repos: [repo('stale', 'runtime:koombea'), repo('fresh', 'local')],
      worktreeMeta: {
        [MAIN]: { displayName: 'main', hostId: 'local' },
        [TWIN]: { displayName: 'main', hostId: 'local' }
      },
      workspaceSession: {
        activeRepoId: 'fresh',
        activeWorktreeId: TWIN,
        activeTabId: 'new-tab',
        tabsByWorktree: {
          [MAIN]: [{ id: 'lead-tab', worktreeId: MAIN }],
          [TWIN]: [{ id: 'new-tab', worktreeId: TWIN }]
        },
        terminalLayoutsByTabId: { 'lead-tab': { root: null }, 'new-tab': { root: null } },
        unifiedTabs: {
          [MAIN]: [{ id: 'lead-tab', worktreeId: MAIN, groupId: 'g-lead' }],
          [TWIN]: [{ id: 'new-tab', worktreeId: TWIN, groupId: 'g-new' }]
        },
        tabGroups: {
          [MAIN]: [
            { id: 'g-lead', worktreeId: MAIN, activeTabId: 'lead-tab', tabOrder: ['lead-tab'] }
          ],
          [TWIN]: [{ id: 'g-new', worktreeId: TWIN, activeTabId: 'new-tab', tabOrder: ['new-tab'] }]
        },
        tabGroupLayouts: {
          [MAIN]: { type: 'leaf', groupId: 'g-lead' },
          [TWIN]: { type: 'leaf', groupId: 'g-new' }
        },
        activeGroupIdByWorktree: { [MAIN]: 'g-lead', [TWIN]: 'g-new' },
        activeWorktreeIdsOnShutdown: [MAIN, TWIN],
        sleepingAgentSessionsByPaneKey: {
          'lead-tab:1': { worktreeId: MAIN, provider: 'claude', sessionId: 'lead' },
          'new-tab:1': { worktreeId: TWIN, provider: 'claude', sessionId: 'new' }
        }
      }
    })
  }

  it('keeps every tab, group and sleeping agent of both records when their main checkouts collide', () => {
    const state = collidingState()

    expect(repairPairedHostRepoRecords(state, ENVIRONMENTS, new Set(['stale']))).toBe(true)

    const session = state.workspaceSession
    const keys = (record: object | undefined) => Object.keys(record ?? {})
    expect(state.repos.map((one) => one.id)).toEqual(['stale'])
    expect(keys(state.worktreeMeta)).toEqual([MAIN])
    expect(session.tabsByWorktree[MAIN].map((tab) => [tab.id, tab.worktreeId])).toEqual([
      ['lead-tab', MAIN],
      ['new-tab', MAIN]
    ])
    expect(session.unifiedTabs![MAIN].map((tab) => tab.id)).toEqual(['lead-tab', 'new-tab'])
    expect(session.tabGroups![MAIN].map((group) => [group.id, group.worktreeId])).toEqual([
      ['g-lead', MAIN],
      ['g-new', MAIN]
    ])
    for (const field of [
      'tabsByWorktree',
      'unifiedTabs',
      'tabGroups',
      'tabGroupLayouts'
    ] as const) {
      expect(keys(session[field])).toEqual([MAIN])
    }
    expect(
      Object.values(session.sleepingAgentSessionsByPaneKey!).map((one) => one.worktreeId)
    ).toEqual([MAIN, MAIN])
    expect(session.activeWorktreeId).toBe(MAIN)
    expect(session.activeRepoId).toBe('stale')
    expect(session.activeWorktreeIdsOnShutdown).toEqual([MAIN])
    expect(state.worktreeMeta[session.activeWorktreeId!]).toBeDefined()
  })

  it('changes nothing on a second start', () => {
    const state = collidingState()
    repairPairedHostRepoRecords(state, ENVIRONMENTS, new Set(['stale']))
    const once = structuredClone(state)

    expect(repairPairedHostRepoRecords(state, ENVIRONMENTS, new Set(['stale']))).toBe(false)

    expect(state).toEqual(once)
  })

  it("keeps a paired project paired when only this computer's lead settings and a local tab name it", () => {
    const host = `runtime:${KOOMBEA_ID}`
    const state = stateOf({
      repos: [repo('paired', host)],
      worktreeMeta: { [`paired::${PATH}`]: { displayName: 'main', hostId: host } },
      settings: { orchestratorGameProjects: { paired: { leadLabel: 'Sonic' } } },
      workspaceSession: {
        activeRepoId: null,
        activeWorktreeId: null,
        tabsByWorktree: { [`paired::${PATH}`]: [{ id: 'tab', worktreeId: `paired::${PATH}` }] }
      }
    })

    expect(repairPairedHostRepoRecords(state, ENVIRONMENTS, new Set())).toBe(false)

    expect(state.repos[0].executionHostId).toBe(host)
  })

  it('changes nothing when a local worktree record is not confirmed by the checkout on this disk', () => {
    const state = collidingState()
    const before = structuredClone(state)

    expect(repairPairedHostRepoRecords(state, ENVIRONMENTS, new Set())).toBe(false)

    expect(state).toEqual(before)
  })

  it("moves the sessions kept under a host's name to its id when the name is normalised", () => {
    const id = `runtime:${KOOMBEA_ID}`
    const remote = (tab: string) => ({
      activeRepoId: null,
      activeWorktreeId: null,
      tabsByWorktree: {
        [`remote-only::/srv/${tab}`]: [{ id: tab, worktreeId: `remote-only::/srv/${tab}` }]
      },
      terminalLayoutsByTabId: { [tab]: { root: null } }
    })
    const state = stateOf({
      repos: [repo('remote-only', 'runtime:koombea')],
      workspaceSessionsByHostId: { 'runtime:koombea': remote('by-name'), [id]: remote('by-id') }
    })

    expect(repairPairedHostRepoRecords(state, ENVIRONMENTS, new Set())).toBe(true)

    const sessions = state.workspaceSessionsByHostId!
    expect(Object.keys(sessions)).toEqual([id])
    expect(Object.keys(sessions[id]!.tabsByWorktree).sort()).toEqual([
      'remote-only::/srv/by-id',
      'remote-only::/srv/by-name'
    ])
    expect(Object.keys(sessions[id]!.terminalLayoutsByTabId).sort()).toEqual(['by-id', 'by-name'])
  })
})

import { describe, expect, it } from 'vitest'
import type { StoreOwnedPersistedState } from '../loading-store/store-owned-state'
import {
  relinkStaleHostRepos,
  repairPairedHostRepoRecords,
  repoHasLocalEvidence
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

    expect(repairPairedHostRepoRecords(state, ENVIRONMENTS)).toBe(true)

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

    expect(repairPairedHostRepoRecords(state, ENVIRONMENTS)).toBe(true)

    expect(state.repos[0].executionHostId).toBe(`runtime:${KOOMBEA_ID}`)
  })

  it('leaves a name that no saved environment, or more than one, carries', () => {
    const state = stateOf({ repos: [repo('a', 'runtime:koombea'), repo('b', 'runtime:gone')] })
    const twins = [...ENVIRONMENTS, { id: 'other', name: 'koombea' }]

    expect(repairPairedHostRepoRecords(state, twins)).toBe(false)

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
      workspaceSession: {
        activeRepoId: null,
        activeWorktreeId: null,
        tabsByWorktree: { [`mine::${PATH}`]: [{ id: 'tab' }] }
      }
    })
    state.repos[1] = { ...state.repos[1], path: '/elsewhere' }

    const result = relinkStaleHostRepos(state, HOST, [
      { id: 'new', path: PATH, canonicalKey: REMOTE.canonicalKey }
    ])

    expect(result).toEqual({ changed: false, unlinkedRepoIds: ['ghost'] })
    expect(state.repos.map((one) => one.id)).toEqual(['mine', 'ghost'])
    expect(repoHasLocalEvidence(state, 'mine')).toBe(true)
  })
})

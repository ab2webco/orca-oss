import { describe, expect, it } from 'vitest'
import type { StoreOwnedPersistedState } from '../loading-store/store-owned-state'
import { relinkStaleHostRepos, repairPairedHostRepoRecords } from './paired-host-repo-repair'

const PATH = '/work/app'
const REMOTE = { canonicalKey: 'example.com/team/app', remoteName: 'origin', remoteUrl: 'x' }
const ENV_ID = 'env-paired'
const BY_ID = `runtime:${ENV_ID}` as const
const ENVIRONMENTS = [{ id: ENV_ID, name: 'paired' }]

function repo(id: string, executionHostId?: string, path = PATH): Record<string, unknown> {
  return {
    id,
    path,
    displayName: 'app',
    badgeColor: 'blue',
    addedAt: 1,
    kind: 'git',
    gitRemoteIdentity: REMOTE,
    ...(executionHostId ? { executionHostId } : {})
  }
}

function asleep(...worktreeIds: string[]): Record<string, unknown> {
  return {
    activeRepoId: null,
    activeWorktreeId: null,
    tabsByWorktree: {},
    sleepingAgentSessionsByPaneKey: Object.fromEntries(
      worktreeIds.map((worktreeId) => [
        `${worktreeId}#tab:leaf`,
        { paneKey: `${worktreeId}#tab:leaf`, worktreeId, agent: 'claude', state: 'working' }
      ])
    )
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

function heldByWorktree(session: unknown): Record<string, boolean> {
  const records = (session as { sleepingAgentSessionsByPaneKey?: object })
    .sleepingAgentSessionsByPaneKey as Record<
    string,
    { worktreeId: string; automaticResumeHeld?: boolean }
  >
  return Object.fromEntries(
    Object.values(records ?? {}).map((one) => [one.worktreeId, one.automaticResumeHeld === true])
  )
}

// ORCA-1808: an agent whose worktree the repair gives a new owner or id waits for a by-hand resume.
describe('the paired-host repair holds the sleeping agents it moves', () => {
  it("holds a restored project's agents in every store and leaves other projects' alone", () => {
    const state = stateOf({
      repos: [repo('stale', 'runtime:paired'), repo('mine', undefined, '/work/other')],
      worktreeMeta: { [`stale::${PATH}`]: { displayName: 'main', hostId: 'local' } },
      workspaceSession: asleep(`stale::${PATH}/local`, 'mine::/work/other'),
      workspaceSessionsByHostId: { 'runtime:paired': asleep(`stale::${PATH}`) }
    })

    repairPairedHostRepoRecords(state, ENVIRONMENTS, new Set(['stale']))

    expect(heldByWorktree(state.workspaceSession)).toEqual({
      [`stale::${PATH}/local`]: true,
      'mine::/work/other': false,
      [`stale::${PATH}`]: true
    })
  })

  it('holds the agents of a store renamed from host name to id, not those already under the id', () => {
    const state = stateOf({
      repos: [repo('remote', 'runtime:paired', '/srv/app')],
      workspaceSessionsByHostId: {
        'runtime:paired': asleep('remote::/srv/app'),
        [BY_ID]: asleep('kept::/srv/kept')
      }
    })

    repairPairedHostRepoRecords(state, ENVIRONMENTS, new Set())

    expect(state.workspaceSessionsByHostId).not.toHaveProperty('runtime:paired')
    expect(heldByWorktree(state.workspaceSessionsByHostId![BY_ID])).toEqual({
      'kept::/srv/kept': false,
      'remote::/srv/app': true
    })
  })

  it('holds the agents of a record re-linked to the id its host lists now', () => {
    const state = stateOf({
      repos: [repo('old', BY_ID), repo('mine', undefined, '/work/other')],
      worktreeMeta: {
        [`old::${PATH}`]: { displayName: 'main', hostId: BY_ID },
        [`old::${PATH}/wt`]: { displayName: 'wt', hostId: BY_ID }
      },
      workspaceSession: asleep(`old::${PATH}/wt`, 'mine::/work/other'),
      workspaceSessionsByHostId: { [BY_ID]: asleep(`old::${PATH}`) }
    })

    const result = relinkStaleHostRepos(state, BY_ID, [
      { id: 'new', path: PATH, canonicalKey: REMOTE.canonicalKey }
    ])

    expect(result).toEqual({ changed: true, unlinkedRepoIds: [] })
    expect(heldByWorktree(state.workspaceSession)).toEqual({
      [`new::${PATH}/wt`]: true,
      'mine::/work/other': false
    })
    expect(heldByWorktree(state.workspaceSessionsByHostId![BY_ID])).toEqual({
      [`new::${PATH}`]: true
    })
  })
})

import { describe, expect, it } from 'vitest'
import type { StoreOwnedPersistedState } from '../loading-store/store-owned-state'
import {
  planPairedHostRepoRepair,
  relinkStaleHostRepos,
  repairPairedHostRepoRecords
} from './paired-host-repo-repair'

const PATH = '/work/app'
const ENV_ID = 'env-paired'
const ENVIRONMENTS = [{ id: ENV_ID, name: 'paired' }]
const BY_NAME = 'runtime:paired'
const BY_ID = `runtime:${ENV_ID}`
const SSH = 'ssh:build-box'

function repo(id: string, executionHostId?: string): Record<string, unknown> {
  return {
    id,
    path: PATH,
    displayName: 'app',
    badgeColor: 'blue',
    addedAt: 1,
    kind: 'git',
    ...(executionHostId ? { executionHostId } : {})
  }
}

function stateOf(repos: unknown[], rows: Record<string, string>): StoreOwnedPersistedState {
  return {
    repos,
    worktreeMeta: Object.fromEntries(
      Object.entries(rows).map(([id, hostId]) => [id, { displayName: '', hostId }])
    ),
    worktreeLineageById: {},
    workspaceLineageByChildKey: {},
    workspaceSession: { activeRepoId: null, activeWorktreeId: null, tabsByWorktree: {} },
    settings: {},
    sparsePresetsByRepo: {}
  } as unknown as StoreOwnedPersistedState
}

function hosts(state: StoreOwnedPersistedState): Record<string, string | undefined> {
  return Object.fromEntries(
    Object.entries(state.worktreeMeta).map(([id, meta]) => [id, meta.hostId])
  )
}

describe("the repair moves a project's worktree rows with it (ORCA-1808)", () => {
  it('restore-local: rows stamped with the paired host by name or by id become local, the twin rows too, and SSH stamps stay', () => {
    const state = stateOf([repo('app', BY_NAME), repo('twin')], {
      [`app::${PATH}`]: 'local',
      [`app::${PATH}-one`]: BY_NAME,
      [`app::${PATH}-two`]: BY_ID,
      [`app::${PATH}-ssh`]: SSH,
      [`twin::${PATH}`]: 'local',
      [`twin::${PATH}-three`]: BY_NAME
    })

    expect(repairPairedHostRepoRecords(state, ENVIRONMENTS, new Set(['app']))).toBe(true)

    expect(state.repos.map((one) => [one.id, one.executionHostId])).toEqual([['app', undefined]])
    expect(hosts(state)).toEqual({
      [`app::${PATH}`]: 'local',
      [`app::${PATH}-one`]: 'local',
      [`app::${PATH}-two`]: 'local',
      [`app::${PATH}-ssh`]: SSH,
      [`app::${PATH}-three`]: 'local'
    })
    expect(planPairedHostRepoRepair(state, ENVIRONMENTS, new Set(['app']))).toEqual([])
  })

  it("host-name-to-id: a paired record's name-stamped rows take the environment's id", () => {
    const state = stateOf([repo('app', BY_NAME)], {
      [`app::${PATH}`]: BY_NAME,
      [`app::${PATH}-one`]: BY_ID,
      [`app::${PATH}-ssh`]: SSH
    })

    expect(repairPairedHostRepoRecords(state, ENVIRONMENTS, new Set())).toBe(true)

    expect(state.repos[0].executionHostId).toBe(BY_ID)
    expect(hosts(state)).toEqual({
      [`app::${PATH}`]: BY_ID,
      [`app::${PATH}-one`]: BY_ID,
      [`app::${PATH}-ssh`]: SSH
    })
    expect(planPairedHostRepoRepair(state, ENVIRONMENTS, new Set())).toEqual([])
  })

  it('heals a project an earlier start already made local whose rows still name the paired host, only when its checkout is confirmed here', () => {
    const rows = {
      [`app::${PATH}`]: 'local',
      [`app::${PATH}-one`]: BY_NAME,
      [`app::${PATH}-two`]: 'local'
    }
    const unconfirmed = stateOf([repo('app')], rows)
    expect(repairPairedHostRepoRecords(unconfirmed, ENVIRONMENTS, new Set())).toBe(false)
    expect(hosts(unconfirmed)[`app::${PATH}-one`]).toBe(BY_NAME)

    const state = stateOf([repo('app')], rows)
    const plan = planPairedHostRepoRepair(state, ENVIRONMENTS, new Set(['app']))
    expect(plan).toEqual([{ kind: 'worktree-host', repoId: 'app', from: BY_NAME, to: 'local' }])
    expect(repairPairedHostRepoRecords(state, ENVIRONMENTS, new Set(['app']))).toBe(true)
    expect(Object.values(hosts(state))).toEqual(['local', 'local', 'local'])
    expect(planPairedHostRepoRepair(state, ENVIRONMENTS, new Set(['app']))).toEqual([])
  })

  it('keeps the host stamps of a project that really runs on the paired host', () => {
    const paired = stateOf([repo('app', BY_ID)], {
      [`app::/remote/app`]: BY_ID,
      [`app::/remote/app-one`]: BY_ID
    })
    const before = structuredClone(paired)

    expect(repairPairedHostRepoRecords(paired, ENVIRONMENTS, new Set(['app']))).toBe(false)
    expect(paired).toEqual(before)
  })

  it("keeps the rows of a paired record that shares its id with this computer's own", () => {
    const state = stateOf([repo('app'), { ...repo('app', BY_ID), path: '/remote/app' }], {
      [`app::${PATH}`]: 'local',
      [`app::/remote/app`]: BY_NAME,
      [`app::/remote/app-one`]: BY_ID
    })

    repairPairedHostRepoRecords(state, ENVIRONMENTS, new Set(['app']))

    expect(hosts(state)).toEqual({
      [`app::${PATH}`]: 'local',
      [`app::/remote/app`]: BY_ID,
      [`app::/remote/app-one`]: BY_ID
    })
  })

  it("after a start, a re-link leaves every row on the re-linked record's host", () => {
    const identity = { canonicalKey: 'example/app', remoteName: 'origin', remoteUrl: 'x' }
    const state = stateOf(
      [{ ...repo('old', BY_NAME), path: '/remote/app', gitRemoteIdentity: identity }],
      { [`old::/remote/app`]: BY_NAME, [`old::/remote/app-one`]: BY_ID }
    )
    repairPairedHostRepoRecords(state, ENVIRONMENTS, new Set())

    const catalog = [{ id: 'new', path: '/remote/app', canonicalKey: 'example/app' }]
    expect(relinkStaleHostRepos(state, BY_ID, catalog).changed).toBe(true)
    expect(state.repos.map((one) => [one.id, one.executionHostId])).toEqual([['new', BY_ID]])
    expect(hosts(state)).toEqual({
      [`new::/remote/app`]: BY_ID,
      [`new::/remote/app-one`]: BY_ID
    })
  })
})

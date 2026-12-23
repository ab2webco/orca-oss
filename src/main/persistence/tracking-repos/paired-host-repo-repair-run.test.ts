import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { StoreOwnedPersistedState } from '../loading-store/store-owned-state'
import { pairedHostRepairBackupPath, runPairedHostRepoRepair } from './paired-host-repo-repair-run'

const KEY = 'github.com/ava/miku-bot'
const ENVIRONMENTS = [{ id: '46247b2e', name: 'koombea' }]
const GIT_WITH_KEY = { kind: 'git' as const, remoteKey: KEY }
const GIT_WITHOUT_REMOTE = { kind: 'git' as const, remoteKey: null }

describe('runPairedHostRepoRepair (ORCA-1808)', () => {
  let dir: string
  let checkout: string
  let dataFile: string

  beforeEach(() => {
    dir = mkdtempSync(join(tmpdir(), 'orca-1808-'))
    checkout = join(dir, 'miku-bot')
    mkdirSync(checkout)
    dataFile = join(dir, 'orca-data.json')
    writeFileSync(dataFile, '{"before":true}')
  })

  afterEach(() => {
    rmSync(dir, { recursive: true, force: true })
  })

  function stampedState(path = checkout): StoreOwnedPersistedState {
    return {
      repos: [
        {
          id: 'stale',
          path,
          displayName: 'miku-bot',
          badgeColor: 'blue',
          addedAt: 1,
          kind: 'git',
          executionHostId: 'runtime:koombea',
          gitRemoteIdentity: { canonicalKey: KEY, remoteName: 'origin', remoteUrl: 'x' }
        }
      ],
      worktreeMeta: { [`stale::${path}`]: { displayName: 'main', hostId: 'local' } },
      worktreeLineageById: {},
      workspaceLineageByChildKey: {},
      workspaceSession: { activeRepoId: null, activeWorktreeId: null, tabsByWorktree: {} },
      settings: {},
      sparsePresetsByRepo: {}
    } as unknown as StoreOwnedPersistedState
  }

  it('keeps one copy of the data file before the first change, logs ids only, and changes nothing on a second start', async () => {
    const state = stampedState()
    const log = vi.fn()
    const options = {
      dataFile,
      listEnvironments: () => ENVIRONMENTS,
      probeCheckout: async () => GIT_WITH_KEY,
      log
    }

    const first = await runPairedHostRepoRepair(state, options)

    expect(first.map((step) => step.kind)).toEqual(['restore-local'])
    expect(state.repos[0].executionHostId).toBeUndefined()
    expect(readFileSync(pairedHostRepairBackupPath(dataFile), 'utf8')).toBe('{"before":true}')
    expect(log).toHaveBeenCalledWith(expect.stringContaining('repo stale runtime:koombea -> local'))
    expect(log.mock.calls.join('')).not.toContain(checkout)

    writeFileSync(dataFile, '{"after":true}')
    const again = await runPairedHostRepoRepair(state, options)

    expect(again).toEqual([])
    expect(log).toHaveBeenCalledTimes(1)

    state.repos.push({ ...state.repos[0], id: 'later', executionHostId: 'runtime:koombea' })
    const later = await runPairedHostRepoRepair(state, options)

    expect(later.map((step) => step.kind)).toEqual(['host-name-to-id'])
    expect(readFileSync(pairedHostRepairBackupPath(dataFile), 'utf8')).toBe('{"before":true}')
  })

  it.each([
    [
      'another git remote',
      KEY,
      async () => ({ kind: 'git' as const, remoteKey: 'github.com/x/y' })
    ],
    ['git finds no remote for a record with one', KEY, async () => GIT_WITHOUT_REMOTE],
    ['git finds a remote for a record without one', null, async () => GIT_WITH_KEY],
    ['the checkout is not a git repo', KEY, async () => null],
    ['git cannot answer or times out', undefined, async () => null],
    [
      'git fails',
      KEY,
      async () => {
        throw new Error('boom')
      }
    ]
  ])('changes nothing and keeps no copy when %s', async (_label, recorded, probe) => {
    const state = stampedState()
    state.repos[0].gitRemoteIdentity =
      typeof recorded === 'string'
        ? { canonicalKey: recorded, remoteName: 'origin', remoteUrl: 'x' }
        : recorded
    const before = structuredClone(state)

    const plan = await runPairedHostRepoRepair(state, {
      dataFile,
      listEnvironments: () => ENVIRONMENTS,
      probeCheckout: probe
    })

    expect(plan).toEqual([])
    expect(state).toEqual(before)
    expect(() => readFileSync(pairedHostRepairBackupPath(dataFile))).toThrow()
  })

  it('does not ask git about a checkout that is not on this disk', async () => {
    const probe = vi.fn(async () => GIT_WITH_KEY)

    await runPairedHostRepoRepair(stampedState(join(dir, 'gone')), {
      dataFile,
      listEnvironments: () => ENVIRONMENTS,
      probeCheckout: probe
    })

    expect(probe).not.toHaveBeenCalled()
  })
  it('warns, changes nothing and keeps no copy when the saved environments cannot be read', async () => {
    const state = stampedState()
    const before = structuredClone(state)
    const warn = vi.fn()

    const plan = await runPairedHostRepoRepair(state, {
      dataFile,
      listEnvironments: () => {
        throw new Error(`invalid environments file at ${dir}`)
      },
      probeCheckout: async () => GIT_WITH_KEY,
      warn
    })

    expect(plan).toEqual([])
    expect(state).toEqual(before)
    expect(() => readFileSync(pairedHostRepairBackupPath(dataFile))).toThrow()
    expect(warn).toHaveBeenCalledTimes(1)
    expect(warn.mock.calls.join('')).not.toContain(dir)
  })

  it('asks git about every candidate checkout at once, so startup waits for one probe, not their sum', async () => {
    const second = join(dir, 'other-bot')
    mkdirSync(second)
    const state = stampedState()
    state.repos.push({ ...state.repos[0], id: 'other', path: second })
    state.worktreeMeta[`other::${second}`] = {
      ...state.worktreeMeta[`stale::${state.repos[0].path}`]
    }
    let inFlight = 0
    let mostInFlight = 0
    const probe = vi.fn(async () => {
      inFlight += 1
      mostInFlight = Math.max(mostInFlight, inFlight)
      await new Promise((resolve) => setTimeout(resolve, 5))
      inFlight -= 1
      return GIT_WITH_KEY
    })

    await runPairedHostRepoRepair(state, {
      dataFile,
      listEnvironments: () => ENVIRONMENTS,
      probeCheckout: probe
    })

    expect(probe).toHaveBeenCalledTimes(2)
    expect(mostInFlight).toBe(2)
  })
  it.each([
    ['a folder project found as a folder', 'folder', undefined, { kind: 'folder' as const }],
    ['a git repo with no remote found without one', 'git', null, GIT_WITHOUT_REMOTE]
  ])('returns %s to local', async (_label, kind, recorded, found) => {
    const state = stampedState()
    state.repos[0] = { ...state.repos[0], kind: kind as 'git' | 'folder' }
    state.repos[0].gitRemoteIdentity = recorded
    const probe = vi.fn(async () => found)

    const plan = await runPairedHostRepoRepair(state, {
      dataFile,
      listEnvironments: () => ENVIRONMENTS,
      probeCheckout: probe
    })

    expect(plan.map((step) => step.kind)).toEqual(['restore-local'])
    expect(probe).toHaveBeenCalledWith(checkout, kind)
    expect(state.repos[0].executionHostId).toBeUndefined()
  })

  it('heals rows an earlier start left naming the paired host once git confirms the checkout, and asks git nothing on the next start', async () => {
    const state = stampedState()
    delete state.repos[0].executionHostId
    state.worktreeMeta[`stale::${checkout}-one`] = {
      ...state.worktreeMeta[`stale::${checkout}`],
      hostId: 'runtime:paired'
    }
    const probe = vi.fn(async () => GIT_WITH_KEY)
    const log = vi.fn()
    const options = { dataFile, listEnvironments: () => ENVIRONMENTS, probeCheckout: probe, log }

    const first = await runPairedHostRepoRepair(state, options)

    expect(first.map((step) => step.kind)).toEqual(['worktree-host'])
    expect(probe).toHaveBeenCalledTimes(1)
    expect(state.worktreeMeta[`stale::${checkout}-one`].hostId).toBe('local')
    expect(log).toHaveBeenCalledWith(
      expect.stringContaining('worktrees of repo stale runtime:paired -> local')
    )
    expect(log.mock.calls.join('')).not.toContain(checkout)
    expect(readFileSync(pairedHostRepairBackupPath(dataFile), 'utf8')).toBe('{"before":true}')

    expect(await runPairedHostRepoRepair(state, options)).toEqual([])
    expect(probe).toHaveBeenCalledTimes(1)
  })
})

import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import type { StoreOwnedPersistedState } from '../loading-store/store-owned-state'
import { pairedHostRepairBackupPath, runPairedHostRepoRepair } from './paired-host-repo-repair-run'

const KEY = 'github.com/ava/miku-bot'
const ENVIRONMENTS = [{ id: '46247b2e', name: 'koombea' }]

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
      environments: ENVIRONMENTS,
      probeCheckoutRemoteKey: async () => KEY,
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
    ['another git remote', async () => 'github.com/someone/else'],
    ['git cannot answer', async () => null],
    [
      'git fails',
      async () => {
        throw new Error('boom')
      }
    ]
  ])('changes nothing and keeps no copy when %s', async (_label, probe) => {
    const state = stampedState()
    const before = structuredClone(state)

    const plan = await runPairedHostRepoRepair(state, {
      dataFile,
      environments: ENVIRONMENTS,
      probeCheckoutRemoteKey: probe
    })

    expect(plan).toEqual([])
    expect(state).toEqual(before)
    expect(() => readFileSync(pairedHostRepairBackupPath(dataFile))).toThrow()
  })

  it('does not ask git about a checkout that is not on this disk', async () => {
    const probe = vi.fn(async () => KEY)

    await runPairedHostRepoRepair(stampedState(join(dir, 'gone')), {
      dataFile,
      environments: ENVIRONMENTS,
      probeCheckoutRemoteKey: probe
    })

    expect(probe).not.toHaveBeenCalled()
  })
})

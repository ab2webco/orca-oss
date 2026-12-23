import { beforeEach, describe, expect, it, vi } from 'vitest'
import { createTestStore } from './store-test-helpers'
import type { Repo } from '../../../../shared/repo-types'
import {
  createCompatibleRuntimeStatusResponseIfNeeded,
  type RuntimeEnvironmentCallRequest
} from '../../runtime/runtime-compatibility-test-fixture'
import { clearRuntimeCompatibilityCacheForTests } from '../../runtime/runtime-rpc-client'

const hostRepo: Repo = {
  id: 'host-repo',
  path: '/Users/ava/Projects/miku-bot',
  displayName: 'miku-bot',
  badgeColor: '#737373',
  gitRemoteIdentity: {
    canonicalKey: 'github.com/ava/miku-bot',
    remoteName: 'origin',
    remoteUrl: 'https://github.com/ava/miku-bot.git'
  },
  addedAt: 1
}

const relinkForHost = vi.fn()

beforeEach(() => {
  clearRuntimeCompatibilityCacheForTests()
  relinkForHost.mockReset().mockResolvedValue({ changed: false, unlinkedRepoIds: [] })
  const call = vi.fn((args: RuntimeEnvironmentCallRequest) => {
    const compatible = createCompatibleRuntimeStatusResponseIfNeeded(args)
    if (compatible) {
      return compatible
    }
    const result = args.method === 'repo.list' ? { repos: [structuredClone(hostRepo)] } : {}
    return { id: `rpc-${args.method}`, ok: true, result, _meta: { runtimeId: 'runtime-remote' } }
  })
  vi.stubGlobal('window', {
    api: {
      repos: { list: vi.fn().mockResolvedValue([]), relinkForHost },
      projects: {
        list: vi.fn().mockResolvedValue([]),
        listHostSetups: vi.fn().mockResolvedValue([])
      },
      projectGroups: { list: vi.fn().mockResolvedValue([]) },
      folderWorkspaces: { list: vi.fn().mockResolvedValue([]) },
      runtimeEnvironments: {
        call,
        list: vi.fn().mockResolvedValue([{ id: 'env-1', name: 'koombea' }])
      }
    },
    dispatchEvent: vi.fn()
  })
})

describe('paired-host re-link (ORCA-1808)', () => {
  it("hands each paired host's catalog to the re-link of this computer's copies", async () => {
    const store = createTestStore()
    store.setState({ settings: { activeRuntimeEnvironmentId: null } as never })

    await store.getState().fetchRuntimeEnvironmentRepos('env-1')

    expect(relinkForHost).toHaveBeenCalledWith({
      hostId: 'runtime:env-1',
      catalog: [{ id: 'host-repo', path: hostRepo.path, canonicalKey: 'github.com/ava/miku-bot' }]
    })
  })

  it("never re-links from this computer's own catalog", async () => {
    const store = createTestStore()
    store.setState({ settings: { activeRuntimeEnvironmentId: null } as never })

    await store.getState().fetchRepos()

    expect(relinkForHost).not.toHaveBeenCalled()
  })

  it('keeps the ids a host could not match, so the sidebar can say they are not linked', async () => {
    relinkForHost.mockResolvedValue({ changed: false, unlinkedRepoIds: ['ghost'] })
    const store = createTestStore()
    store.setState({ settings: { activeRuntimeEnvironmentId: null } as never })

    await store.getState().fetchRuntimeEnvironmentRepos('env-1')

    await vi.waitFor(() =>
      expect(store.getState().pairedHostUnlinkedRepoIds).toEqual({ 'runtime:env-1': ['ghost'] })
    )
  })
})

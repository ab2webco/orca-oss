import { beforeEach, describe, expect, it, vi } from 'vitest'
import { detectGitOwnRemoteKey } from '../../../repo-git-remote-identity'
import { resetRepoOwnRemoteKeysForTests } from '../../../repo-own-remote-key'
import type { OrcaRuntimeService } from '../../orca-runtime'
import { RpcDispatcher } from '../dispatcher'
import { REPO_METHODS } from './repo'

vi.mock('../../../repo-git-remote-identity', () => ({
  detectGitOwnRemoteKey: vi.fn()
}))

const repoRecord = (id: string, canonicalKey: string, remoteName: string) => ({
  id,
  displayName: id,
  path: `/work/${id}`,
  kind: 'git' as const,
  connectionId: null,
  externalWorktreeVisibility: 'show',
  gitRemoteIdentity: { canonicalKey, remoteName, remoteUrl: `https://${canonicalKey}` }
})

// imac's orca-oss: origin ab2webco/orca-oss, upstream stablyai/orca.
const fork = repoRecord('orca-oss', 'github.com/stablyai/orca', 'upstream')
const plain = repoRecord('notes', 'github.com/ab2webco/notes', 'origin')

const dispatch = async (method: string, params?: unknown) => {
  const runtime = {
    getRuntimeId: () => 'runtime',
    enrichMissingRepoGitRemoteIdentities: vi.fn(),
    listRepos: () => [fork, plain],
    showRepo: async () => fork
  } as unknown as OrcaRuntimeService
  const dispatcher = new RpcDispatcher({ runtime, methods: REPO_METHODS })
  return (await dispatcher.dispatch({ id: 'r', authToken: 't', method, params })) as {
    result: { repos?: Record<string, unknown>[]; repo?: Record<string, unknown> }
  }
}

beforeEach(() => {
  resetRepoOwnRemoteKeysForTests()
  vi.mocked(detectGitOwnRemoteKey).mockReset()
  vi.mocked(detectGitOwnRemoteKey).mockResolvedValue('github.com/ab2webco/orca-oss')
})

describe("repo.list and repo.show send a fork's own remote (ORCA-1743)", () => {
  it('reads the own remote of a repo whose identity names its upstream, and only that one', async () => {
    const { result } = await dispatch('repo.list')

    expect(result.repos?.[0]).toMatchObject({
      id: 'orca-oss',
      gitOwnRemoteKey: 'github.com/ab2webco/orca-oss'
    })
    expect(result.repos?.[1]).not.toHaveProperty('gitOwnRemoteKey')
    expect(detectGitOwnRemoteKey).toHaveBeenCalledTimes(1)
    expect(detectGitOwnRemoteKey).toHaveBeenCalledWith('/work/orca-oss', null)
  })

  it('sends it on repo.show too', async () => {
    const { result } = await dispatch('repo.show', { repo: 'name:orca-oss' })

    expect(result.repo).toMatchObject({ gitOwnRemoteKey: 'github.com/ab2webco/orca-oss' })
  })

  it('reads the remotes once for repeated lists', async () => {
    await dispatch('repo.list')
    await dispatch('repo.list')

    expect(detectGitOwnRemoteKey).toHaveBeenCalledTimes(1)
  })
})

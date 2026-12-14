import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { detectGitOwnRemoteKey } from './repo-git-remote-identity'
import {
  OWN_REMOTE_KEY_TTL_MS,
  OWN_REMOTE_KEY_WAIT_MS,
  resetRepoOwnRemoteKeysForTests,
  withOwnRemoteKey
} from './repo-own-remote-key'

vi.mock('./repo-git-remote-identity', () => ({
  detectGitOwnRemoteKey: vi.fn()
}))

const fork = {
  id: 'r_orca',
  path: '/work/orca-oss',
  connectionId: 'ssh_box',
  gitRemoteIdentity: {
    canonicalKey: 'github.com/stablyai/orca',
    remoteName: 'upstream',
    remoteUrl: 'https://github.com/stablyai/orca'
  }
}

beforeEach(() => {
  vi.useFakeTimers()
  resetRepoOwnRemoteKeysForTests()
  vi.mocked(detectGitOwnRemoteKey).mockReset()
})

afterEach(() => {
  vi.useRealTimers()
})

describe('withOwnRemoteKey (ORCA-1743)', () => {
  it('reads nothing for a repo whose identity is already its own remote, or that has none', async () => {
    const origin = {
      ...fork,
      gitRemoteIdentity: { ...fork.gitRemoteIdentity, remoteName: 'origin' }
    }
    await expect(withOwnRemoteKey(origin)).resolves.toBe(origin)
    await expect(
      withOwnRemoteKey({ ...fork, gitRemoteIdentity: null })
    ).resolves.not.toHaveProperty('gitOwnRemoteKey')
    expect(detectGitOwnRemoteKey).not.toHaveBeenCalled()
  })

  it('answers without the field when the host is slow, and with it once the read lands', async () => {
    let land: (key: string) => void = () => {}
    vi.mocked(detectGitOwnRemoteKey).mockReturnValue(
      new Promise((resolve) => {
        land = resolve
      })
    )

    const slow = withOwnRemoteKey(fork)
    await vi.advanceTimersByTimeAsync(OWN_REMOTE_KEY_WAIT_MS)
    await expect(slow).resolves.not.toHaveProperty('gitOwnRemoteKey')

    land('github.com/ab2webco/orca-oss')
    await expect(withOwnRemoteKey(fork)).resolves.toMatchObject({
      gitOwnRemoteKey: 'github.com/ab2webco/orca-oss'
    })
    expect(detectGitOwnRemoteKey).toHaveBeenCalledTimes(1)
    expect(detectGitOwnRemoteKey).toHaveBeenCalledWith('/work/orca-oss', 'ssh_box')
  })

  it('reads the remotes again after the TTL, so a changed origin lands', async () => {
    vi.mocked(detectGitOwnRemoteKey)
      .mockResolvedValueOnce('github.com/ab2webco/orca-oss')
      .mockResolvedValueOnce('github.com/ab2webco/orca-next')

    await expect(withOwnRemoteKey(fork)).resolves.toMatchObject({
      gitOwnRemoteKey: 'github.com/ab2webco/orca-oss'
    })
    vi.advanceTimersByTime(OWN_REMOTE_KEY_TTL_MS + 1)
    await expect(withOwnRemoteKey(fork)).resolves.toMatchObject({
      gitOwnRemoteKey: 'github.com/ab2webco/orca-next'
    })
  })
})

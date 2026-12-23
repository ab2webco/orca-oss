import { stat } from 'node:fs/promises'
import { isGitRepoAsync } from './git/repo-probe-async'
import { probeGitRemoteIdentity } from './repo-git-remote-identity'

/** What sits at a project's path on this disk: a folder, or a git repo with its remote key (null: no remote). */
export type CheckoutProbe = { kind: 'folder' } | { kind: 'git'; remoteKey: string | null }

async function probeCheckout(path: string, kind: 'git' | 'folder'): Promise<CheckoutProbe | null> {
  if (kind === 'folder') {
    const found = await stat(path).catch(() => null)
    return found?.isDirectory() ? { kind: 'folder' } : null
  }
  if (!(await isGitRepoAsync(path))) {
    return null
  }
  const remote = await probeGitRemoteIdentity(path)
  if (remote.status === 'unavailable') {
    return null
  }
  return {
    kind: 'git',
    remoteKey: remote.status === 'resolved' ? remote.identity.canonicalKey : null
  }
}

/** Bounded so a slow git never holds startup; null (a timeout, a failure, the wrong kind) changes nothing. */
export function probeCheckoutWithin(
  timeoutMs: number
): (path: string, kind: 'git' | 'folder') => Promise<CheckoutProbe | null> {
  return async (path, kind) => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), timeoutMs)
    })
    try {
      return await Promise.race([probeCheckout(path, kind).catch(() => null), timeout])
    } finally {
      clearTimeout(timer)
    }
  }
}

import type { Repo } from '../shared/repo-types'
import type { RepoWithOwnRemoteKey } from '../shared/orchestrator-game-member-repo-scope'
import { detectGitOwnRemoteKey } from './repo-git-remote-identity'

export const OWN_REMOTE_KEY_TTL_MS = 60_000
// Why a cap: repo.list must answer while an SSH repo's host is slow; a later list reads the landed key.
export const OWN_REMOTE_KEY_WAIT_MS = 2_000

type OwnRemoteKeyRead = { startedAt: number; key: Promise<string | null>; landed?: string | null }

const reads = new Map<string, OwnRemoteKeyRead>()

function readOf(repo: Pick<Repo, 'path' | 'connectionId' | 'gitRemoteIdentity'>): OwnRemoteKeyRead {
  const location = `${repo.connectionId ?? 'local'}\0${repo.path}\0${repo.gitRemoteIdentity?.remoteUrl}`
  const cached = reads.get(location)
  if (cached && Date.now() - cached.startedAt < OWN_REMOTE_KEY_TTL_MS) {
    return cached
  }
  const read: OwnRemoteKeyRead = {
    startedAt: Date.now(),
    key: detectGitOwnRemoteKey(repo.path, repo.connectionId)
  }
  void read.key.then((key) => {
    read.landed = key
  })
  reads.set(location, read)
  return read
}

async function ownRemoteKeyOf(
  repo: Pick<Repo, 'path' | 'connectionId' | 'gitRemoteIdentity'>
): Promise<string | null | undefined> {
  const read = readOf(repo)
  if (read.landed !== undefined) {
    return read.landed
  }
  let stop = (): void => {}
  const late = new Promise<undefined>((resolve) => {
    const timer = setTimeout(() => resolve(undefined), OWN_REMOTE_KEY_WAIT_MS)
    stop = () => clearTimeout(timer)
  })
  try {
    return await Promise.race([read.key, late])
  } finally {
    stop()
  }
}

/**
 * The repo with its own remote when its identity names `upstream`, so a lead on another host can tell
 * its fork's clone from any other fork's (ORCA-1743). Optional on the wire: old clients ignore it.
 */
export async function withOwnRemoteKey<
  T extends Pick<Repo, 'path' | 'connectionId' | 'gitRemoteIdentity'>
>(repo: T): Promise<T & RepoWithOwnRemoteKey> {
  if (repo.gitRemoteIdentity?.remoteName !== 'upstream') {
    return repo
  }
  const gitOwnRemoteKey = await ownRemoteKeyOf(repo)
  return gitOwnRemoteKey === undefined ? repo : { ...repo, gitOwnRemoteKey }
}

export function resetRepoOwnRemoteKeysForTests(): void {
  reads.clear()
}

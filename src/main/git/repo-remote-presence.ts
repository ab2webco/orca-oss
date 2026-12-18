import { readLocalGitConfigSignature } from '../github/local-git-config-signature'
import { getSshGitProvider, getSshGitProviderGeneration } from '../providers/ssh-git-dispatch'
import { runCoalescedProbe, type CoalescedProbes } from './coalesced-probe'
import { REMOTE_URL_PROBE_TIMEOUT_MS, type RemoteUrlProbeContext } from './remote-url-probe'
import { gitExecFileAsync } from './runner'

/**
 * Whether a repo has any Git remote, the precondition for every hosted review
 * (GitHub, GitLab, Bitbucket, Azure DevOps, Gitea).
 *
 * Why: a repo with no remote can never have a review, yet background polling
 * asked every provider about it on each pass and spent ~900 spawns an hour on
 * a 10-worktree repo (ORCA-1801). The answer only changes when Git config does.
 */

// Why: SSH and WSL configs cannot be stat'ed from here, so a remote added there
// is noticed after this long instead of on the next config write.
const UNSIGNED_CACHE_TTL_MS = 5 * 60_000
const MAX_ENTRIES = 512

type Entry = { hasRemote: boolean; configSignature?: string; expiresAt: number }

const cache = new Map<string, Entry>()
const inFlight: CoalescedProbes<boolean | null> = new Map()

function cacheKey(context: RemoteUrlProbeContext): string {
  const runtime = context.connectionId
    ? `ssh:${context.connectionId}:${getSshGitProviderGeneration(context.connectionId)}`
    : `local:${context.wslDistro ?? 'host'}`
  return `${runtime}\0${context.repoPath}`
}

async function listRemotes(context: RemoteUrlProbeContext): Promise<string | null> {
  if (context.connectionId) {
    const provider = getSshGitProvider(context.connectionId)
    if (!provider) {
      return null
    }
    const { stdout } = await provider.exec(['remote'], context.repoPath, {
      signal: AbortSignal.timeout(REMOTE_URL_PROBE_TIMEOUT_MS)
    })
    return stdout
  }
  const { stdout } = await gitExecFileAsync(['remote'], {
    cwd: context.repoPath,
    timeout: REMOTE_URL_PROBE_TIMEOUT_MS,
    ...(context.wslDistro ? { wslDistro: context.wslDistro } : {})
  })
  return stdout
}

/**
 * True or false when Git answered; null when it could not be asked (SSH relay
 * down, git failed or timed out), so callers keep their normal lookup path.
 */
export async function repoHasRemote(context: RemoteUrlProbeContext): Promise<boolean | null> {
  const key = cacheKey(context)
  const signature = await readLocalGitConfigSignature(context)
  const cached = cache.get(key)
  if (cached) {
    const stillValid =
      cached.configSignature !== undefined
        ? cached.configSignature === signature
        : cached.expiresAt > Date.now()
    if (stillValid) {
      return cached.hasRemote
    }
    cache.delete(key)
  }
  return runCoalescedProbe(inFlight, key, async (ownsKey) => {
    let stdout: string | null
    try {
      stdout = await listRemotes(context)
    } catch {
      return null
    }
    if (stdout === null) {
      return null
    }
    const hasRemote = stdout.trim().length > 0
    if (ownsKey()) {
      cache.delete(key)
      cache.set(key, {
        hasRemote,
        ...(signature !== undefined ? { configSignature: signature } : {}),
        expiresAt: Date.now() + UNSIGNED_CACHE_TTL_MS
      })
      if (cache.size > MAX_ENTRIES) {
        const oldest = cache.keys().next().value
        if (oldest !== undefined) {
          cache.delete(oldest)
        }
      }
    }
    return hasRemote
  })
}

/** @internal - exposed for tests only */
export function _resetRepoRemotePresenceCache(): void {
  cache.clear()
  inFlight.clear()
}

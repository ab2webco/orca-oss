import { detectGitRemoteIdentity } from './repo-git-remote-identity'

/** Bounded so a slow git never holds startup; a timeout reads as "cannot tell", which changes nothing. */
export function probeCheckoutRemoteKeyWithin(
  timeoutMs: number
): (path: string) => Promise<string | null> {
  return async (path) => {
    let timer: ReturnType<typeof setTimeout> | undefined
    const timeout = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), timeoutMs)
    })
    try {
      return await Promise.race([
        detectGitRemoteIdentity(path).then((identity) => identity?.canonicalKey ?? null),
        timeout
      ])
    } finally {
      clearTimeout(timer)
    }
  }
}

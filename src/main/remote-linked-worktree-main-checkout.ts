import { posix } from 'node:path'
import type { IFilesystemProvider } from './providers/types'
import {
  isWindowsAbsolutePathLike,
  normalizeRuntimePathSeparators
} from '../shared/cross-platform-path'
import { isTooBroadForRepositoryTrust } from '../shared/claude-repository-trust-scope'

/**
 * The main checkout of a linked worktree on a remote host, read from its `.git` file and the
 * `commondir` git keeps beside it; null for a main checkout, a bare or separate git dir, any read failure,
 * or a checkout as broad as `home` or a root, since Claude's trust would cover everything under it.
 */
export async function remoteLinkedWorktreeMainCheckoutOf(
  fsProvider: IFilesystemProvider,
  worktreePath: string,
  home: string
): Promise<string | null> {
  try {
    const worktree = normalizeRuntimePathSeparators(worktreePath).replace(/\/$/, '')
    const dotGit = await fsProvider.readFile(`${worktree}/.git`)
    const gitDirLine = dotGit.isBinary ? null : /^gitdir:\s*(.+?)\s*$/m.exec(dotGit.content)
    if (!gitDirLine) {
      return null
    }
    const gitDir = resolveAgainst(worktree, gitDirLine[1])
    const commonDirFile = await fsProvider.readFile(`${gitDir}/commondir`)
    if (commonDirFile.isBinary) {
      return null
    }
    const commonDir = resolveAgainst(gitDir, commonDirFile.content.trim())
    if (posix.basename(commonDir) !== '.git') {
      return null
    }
    const mainCheckout = posix.dirname(commonDir)
    // Why: Claude keys the repository by its realpath, so a checkout under a symlinked parent would miss.
    const resolved = await fsProvider.realpath(mainCheckout).catch(() => mainCheckout)
    return [mainCheckout, resolved].some((path) => isTooBroadForRepositoryTrust(path, home))
      ? null
      : resolved
  } catch {
    return null
  }
}

function resolveAgainst(base: string, target: string): string {
  const path = normalizeRuntimePathSeparators(target)
  const absolute = path.startsWith('/') || isWindowsAbsolutePathLike(path)
  return posix.normalize(absolute ? path : `${base}/${path}`).replace(/\/$/, '')
}

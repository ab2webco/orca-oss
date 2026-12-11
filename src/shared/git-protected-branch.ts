import type { GitBranchCleanupExec } from './git-branch-cleanup'

const ALWAYS_PROTECTED_BRANCH_NAMES = new Set(['main', 'master'])

function namesBranch(ref: string, branchName: string): boolean {
  const trimmed = ref.trim()
  // Suffix match over-protects a branch that shares a remote branch's tail; keeping a branch is the safe error.
  return trimmed === branchName || trimmed.endsWith(`/${branchName}`)
}

function readConfigEntries(stdout: string): [key: string, value: string][] {
  return stdout
    .split('\0')
    .filter(Boolean)
    .map((entry) => {
      const newline = entry.indexOf('\n')
      return newline === -1 ? [entry, ''] : [entry.slice(0, newline), entry.slice(newline + 1)]
    })
}

function isBaseOfAnotherBranch(key: string, value: string, branchName: string): boolean {
  // Section and variable names are lowercased by Git; the branch subsection keeps its case.
  if (!key.toLowerCase().startsWith('branch.') || !key.toLowerCase().endsWith('.base')) {
    return false
  }
  const owner = key.slice('branch.'.length, -'.base'.length)
  return owner !== branchName && namesBranch(value, branchName)
}

/**
 * True for a branch a worktree removal must never delete: `main`, `master`, `init.defaultBranch`,
 * any remote's HEAD branch, or a branch another branch records as its `branch.<name>.base`.
 * Fails closed: when Git cannot answer, the branch is kept.
 */
export async function isProtectedCleanupBranch(
  runGit: GitBranchCleanupExec,
  branchName: string
): Promise<boolean> {
  const name = branchName.replace(/^refs\/heads\//, '').trim()
  if (!name || ALWAYS_PROTECTED_BRANCH_NAMES.has(name.toLowerCase())) {
    return true
  }
  try {
    const [config, remoteRefs] = await Promise.all([
      runGit(['config', '-z', '--list']),
      runGit(['for-each-ref', '--format=%(refname)%00%(symref)', 'refs/remotes'])
    ])
    for (const [key, value] of readConfigEntries(config.stdout)) {
      if (key.toLowerCase() === 'init.defaultbranch' && value.trim() === name) {
        return true
      }
      if (isBaseOfAnotherBranch(key, value, name)) {
        return true
      }
    }
    for (const line of remoteRefs.stdout.split(/\r?\n/)) {
      const [refname, symref] = line.split('\0')
      if (!refname?.endsWith('/HEAD') || !symref) {
        continue
      }
      const remotePrefix = refname.slice(0, -'HEAD'.length)
      if (symref.startsWith(remotePrefix) && symref.slice(remotePrefix.length) === name) {
        return true
      }
    }
    return false
  } catch {
    return true
  }
}

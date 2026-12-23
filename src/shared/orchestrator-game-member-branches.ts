/** How many branches a member's worktree was on that `game review` looks at, newest first. */
export const GAME_MEMBER_BRANCHES_MAX = 12

/** The `git log -g` reading of a worktree's own HEAD reflog that the branches come from. */
export const GAME_MEMBER_REFLOG_ARGS = ['log', '-g', '--format=%gs', '-n', '300', 'HEAD']

const CHECKOUT = /^checkout: moving from (\S+) to (\S+)$/
const OBJECT_ID = /^[0-9a-f]{40}([0-9a-f]{24})?$/i

const isBranchName = (name: string): boolean => name !== 'HEAD' && !OBJECT_ID.test(name)

/**
 * The branches a worktree had checked out, newest first, from its HEAD reflog's subjects. Why the
 * reflog: a member opens each later PR from a new branch, and only this worktree's own log keeps
 * the ones it left (ORCA-1774).
 */
export function gameMemberBranchesOfReflog(subjects: string): string[] {
  const branches: string[] = []
  for (const line of subjects.split('\n')) {
    const moved = CHECKOUT.exec(line.trim())
    for (const name of moved ? [moved[2]!, moved[1]!] : []) {
      if (isBranchName(name) && !branches.includes(name)) {
        branches.push(name)
      }
    }
    if (branches.length >= GAME_MEMBER_BRANCHES_MAX) {
      return branches.slice(0, GAME_MEMBER_BRANCHES_MAX)
    }
  }
  return branches
}

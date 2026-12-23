/** How many branches a member's worktree was on that `game review` looks at, newest first. */
export const GAME_MEMBER_BRANCHES_MAX = 12

/** How long each git read of a member's branches may run on its host; a dead filesystem would hang it. */
export const GAME_MEMBER_GIT_TIMEOUT_MS = 10_000

/** The `git log -g` reading of a worktree's own HEAD reflog that the branches come from. */
export const GAME_MEMBER_REFLOG_ARGS = ['log', '-g', '--format=%gs', '-n', '300', 'HEAD']

/** The worktree's local branches, which a reflog name must be to count. */
export const GAME_MEMBER_HEADS_ARGS = ['for-each-ref', '--format=%(refname)', 'refs/heads/']

const CHECKOUT = /^checkout: moving from (\S+) to (\S+)$/

/** What the member's host read from git to name its branches. */
export type GameMemberBranchSources = {
  /** `GAME_MEMBER_REFLOG_ARGS` output. */
  reflog: string
  /** `GAME_MEMBER_HEADS_ARGS` output. */
  heads: string
  /** The repo's default base ref, like `origin/main` or `main`; null when git names none. */
  defaultBaseRef: string | null
}

/**
 * The local branches a worktree had checked out, newest first, from its HEAD reflog's subjects.
 * Why the reflog: a member opens each later PR from a new branch, and only this worktree's own log
 * keeps the ones it left (ORCA-1774). Why local branches only: git records a checkout's argument as
 * typed, so a SHA, tag, remote ref or `HEAD~1` would each cost a PR read and a slot.
 */
export function gameMemberBranchesOf(sources: GameMemberBranchSources): string[] {
  const heads = new Set(
    sources.heads
      .split('\n')
      .map((line) => line.trim())
      .filter((line) => line.startsWith('refs/heads/'))
      .map((line) => line.slice('refs/heads/'.length))
  )
  const base = sources.defaultBaseRef
  // Why both: `origin/main` names the local `main`, and a probe can name `main` itself.
  const defaults = new Set(base ? [base, base.slice(base.indexOf('/') + 1)] : [])
  const branches: string[] = []
  for (const line of sources.reflog.split('\n')) {
    const moved = CHECKOUT.exec(line.trim())
    for (const name of moved ? [moved[2]!, moved[1]!] : []) {
      if (heads.has(name) && !defaults.has(name) && !branches.includes(name)) {
        branches.push(name)
      }
    }
    if (branches.length >= GAME_MEMBER_BRANCHES_MAX) {
      return branches.slice(0, GAME_MEMBER_BRANCHES_MAX)
    }
  }
  return branches
}

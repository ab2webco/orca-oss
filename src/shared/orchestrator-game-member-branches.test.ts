import { describe, expect, it } from 'vitest'
import {
  GAME_MEMBER_BRANCHES_MAX,
  gameMemberBranchesOfReflog
} from './orchestrator-game-member-branches'

const SHA = 'a8bc5a595e576c280deb60c973db9ccf8d4e0e98'

describe('gameMemberBranchesOfReflog', () => {
  it('names the branches a worktree was on, newest first, without detached heads', () => {
    // Subjects as `git log -g --format=%gs HEAD` printed them in a member-like worktree.
    const reflog = [
      `checkout: moving from ${SHA} to u/orca-1-three`,
      'checkout: moving from u/orca-1 to HEAD',
      'checkout: moving from u/orca-1-three to u/orca-1',
      'checkout: moving from u/orca-1-two to u/orca-1-three',
      'checkout: moving from u/orca-1 to u/orca-1-two',
      'commit: b',
      'reset: moving to HEAD',
      ''
    ].join('\n')

    expect(gameMemberBranchesOfReflog(reflog)).toEqual([
      'u/orca-1-three',
      'u/orca-1',
      'u/orca-1-two'
    ])
  })

  it('keeps at most the newest few', () => {
    const reflog = Array.from(
      { length: 30 },
      (_, index) => `checkout: moving from b${index + 1} to b${index}`
    ).join('\n')

    const branches = gameMemberBranchesOfReflog(reflog)
    expect(branches).toHaveLength(GAME_MEMBER_BRANCHES_MAX)
    expect(branches.slice(0, 3)).toEqual(['b0', 'b1', 'b2'])
  })

  it('reads nothing from a worktree that never switched', () => {
    expect(gameMemberBranchesOfReflog('commit: a\nreset: moving to HEAD\n')).toEqual([])
  })
})

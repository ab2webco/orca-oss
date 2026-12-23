import { describe, expect, it } from 'vitest'
import { GAME_MEMBER_BRANCHES_MAX, gameMemberBranchesOf } from './orchestrator-game-member-branches'

const SHA = 'a8bc5a595e576c280deb60c973db9ccf8d4e0e98'

const headsOf = (...names: string[]) => names.map((name) => `refs/heads/${name}`).join('\n')

describe('gameMemberBranchesOf', () => {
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

    expect(
      gameMemberBranchesOf({
        reflog,
        heads: headsOf('main', 'u/orca-1', 'u/orca-1-two', 'u/orca-1-three'),
        defaultBaseRef: 'origin/main'
      })
    ).toEqual(['u/orca-1-three', 'u/orca-1', 'u/orca-1-two'])
  })

  it('keeps only local branches, never a SHA, tag, remote ref, HEAD~1 or the default branch', () => {
    // Why these names: git records a checkout's argument as typed (measured in the PR #1979 review).
    const reflog = [
      'checkout: moving from c24ba16 to ana/cin-12',
      'checkout: moving from origin/main to c24ba16',
      'checkout: moving from ana/x to origin/main',
      'checkout: moving from v1.2.0 to ana/x',
      'checkout: moving from HEAD~1 to v1.2.0',
      'checkout: moving from main to HEAD~1',
      'checkout: moving from ana/cin-12-old to main'
    ].join('\n')

    expect(
      gameMemberBranchesOf({
        reflog,
        heads: headsOf('main', 'ana/cin-12', 'ana/x', 'ana/cin-12-old'),
        defaultBaseRef: 'origin/main'
      })
    ).toEqual(['ana/cin-12', 'ana/x', 'ana/cin-12-old'])
  })

  it('drops a local default branch the probes name without a remote', () => {
    const reflog = 'checkout: moving from master to ana/cin-12\n'

    expect(
      gameMemberBranchesOf({
        reflog,
        heads: headsOf('master', 'ana/cin-12'),
        defaultBaseRef: 'master'
      })
    ).toEqual(['ana/cin-12'])
  })

  it('applies the limit after the names that are not branches are gone', () => {
    const junk = Array.from(
      { length: 20 },
      (_, index) => `checkout: moving from ${index.toString(16).padStart(7, '0')} to origin/main`
    )
    const reflog = [...junk, 'checkout: moving from ana/cin-12-two to ana/cin-12'].join('\n')

    expect(
      gameMemberBranchesOf({
        reflog,
        heads: headsOf('ana/cin-12', 'ana/cin-12-two'),
        defaultBaseRef: null
      })
    ).toEqual(['ana/cin-12', 'ana/cin-12-two'])
  })

  it('keeps at most the newest few', () => {
    const reflog = Array.from(
      { length: 30 },
      (_, index) => `checkout: moving from b${index + 1} to b${index}`
    ).join('\n')
    const heads = headsOf(...Array.from({ length: 31 }, (_, index) => `b${index}`))

    const branches = gameMemberBranchesOf({ reflog, heads, defaultBaseRef: null })
    expect(branches).toHaveLength(GAME_MEMBER_BRANCHES_MAX)
    expect(branches.slice(0, 3)).toEqual(['b0', 'b1', 'b2'])
  })

  it('reads nothing from a worktree that never switched', () => {
    expect(
      gameMemberBranchesOf({
        reflog: 'commit: a\nreset: moving to HEAD\n',
        heads: headsOf('main'),
        defaultBaseRef: 'origin/main'
      })
    ).toEqual([])
  })
})

import { describe, expect, it } from 'vitest'
import { gameAgentOf, gameReviewOf } from './orchestrator-game-state'
import {
  statusGroupOfJira,
  statusGroupOfName,
  statusGroupOfPlane
} from './orchestrator-game-status-group'

describe('statusGroupOfPlane', () => {
  it('maps Plane state groups, with review read from the state name', () => {
    expect(statusGroupOfPlane('backlog', 'Backlog')).toBe('backlog')
    expect(statusGroupOfPlane('unstarted', 'Todo')).toBe('todo')
    expect(statusGroupOfPlane('started', 'In Progress')).toBe('in_progress')
    expect(statusGroupOfPlane('started', 'In Review')).toBe('review')
    expect(statusGroupOfPlane('completed', 'Done')).toBe('done')
    expect(statusGroupOfPlane('cancelled', 'Cancelled')).toBe('cancelled')
    expect(statusGroupOfPlane('triage', 'Triage')).toBe('unknown')
  })
})

describe('statusGroupOfName', () => {
  it('reads common tracker state names', () => {
    expect(statusGroupOfName('Backlog')).toBe('backlog')
    expect(statusGroupOfName('To Do')).toBe('todo')
    expect(statusGroupOfName('In Progress')).toBe('in_progress')
    expect(statusGroupOfName('Code Review')).toBe('review')
    expect(statusGroupOfName('QA')).toBe('review')
    expect(statusGroupOfName('Done')).toBe('done')
    expect(statusGroupOfName('Canceled')).toBe('cancelled')
    expect(statusGroupOfName('Blocked by vendor')).toBe('unknown')
  })
})

describe('statusGroupOfJira', () => {
  it('maps the Jira status category, with review read from the status name', () => {
    expect(statusGroupOfJira('new', 'To Do')).toBe('todo')
    expect(statusGroupOfJira('indeterminate', 'In Progress')).toBe('in_progress')
    expect(statusGroupOfJira('indeterminate', 'QA')).toBe('review')
    expect(statusGroupOfJira('done', "Won't Do")).toBe('cancelled')
    expect(statusGroupOfJira('done', 'Done')).toBe('done')
    expect(statusGroupOfJira('undefined', 'Backlog')).toBe('backlog')
  })
})

describe('gameAgentOf', () => {
  it('turns an Orca agent row into a fleet member', () => {
    expect(
      gameAgentOf(
        {
          paneKey: 'tab:leaf',
          state: 'blocked',
          agentType: 'claude',
          displayName: null,
          taskTitle: 'Wire the CLI',
          toolName: 'Bash'
        },
        'tab:leaf'
      )
    ).toEqual({
      paneKey: 'tab:leaf',
      displayName: 'Wire the CLI',
      agentType: 'claude',
      state: 'waiting',
      toolName: 'Bash',
      isLeader: true
    })
  })
  it("keeps a short, clean preview of the member's tool input, and none when it has none", () => {
    const row = {
      paneKey: 'tab:leaf',
      state: 'working' as const,
      agentType: 'claude' as const,
      displayName: 'Arthur',
      taskTitle: null,
      toolName: 'Bash'
    }
    expect(gameAgentOf({ ...row, toolInput: 'gh pr checks 912\u001b[31m' }, null).toolInput).toBe(
      'gh pr checks 912'
    )
    expect(gameAgentOf({ ...row, toolInput: 'x'.repeat(500) }, null).toolInput).toHaveLength(200)
    expect(gameAgentOf({ ...row, toolInput: null }, null)).not.toHaveProperty('toolInput')
    expect(gameAgentOf({ ...row, toolInput: '  ' }, null)).not.toHaveProperty('toolInput')
  })

  // ORCA-1783: after a restart Bruno read "En reposo" while his host counted him waiting on the person.
  it('keeps a row restored waiting on the person waiting, and a restored working one idle', () => {
    const row = {
      paneKey: 'tab:leaf',
      agentType: 'claude' as const,
      displayName: 'Bruno · RES-3',
      taskTitle: null,
      toolName: 'Bash',
      toolInput: 'pnpm db:migrate',
      restoredUnconfirmed: true
    }
    expect(gameAgentOf({ ...row, state: 'waiting' }, null)).toMatchObject({
      state: 'waiting',
      toolName: 'Bash',
      toolInput: 'pnpm db:migrate'
    })
    expect(gameAgentOf({ ...row, state: 'blocked' }, null).state).toBe('waiting')
    // Why (ORCA-1130): a working turn may have ended while Orca was down; a prompt cannot be answered.
    expect(gameAgentOf({ ...row, state: 'working' }, null)).toMatchObject({
      state: 'idle',
      toolName: null
    })
  })

  // ORCA-1783 (R3): a prompt whose PTY died with a reboot is gone, yet the row said Needs you for good.
  it('reads a restored waiting row idle once its host knows its PTY is gone', () => {
    const row = {
      paneKey: 'tab:leaf',
      agentType: 'claude' as const,
      displayName: 'Bruno · RES-3',
      taskTitle: null,
      toolName: 'Bash',
      toolInput: 'pnpm db:migrate',
      restoredUnconfirmed: true,
      state: 'waiting' as const
    }
    expect(gameAgentOf({ ...row, noLiveTerminal: true }, null)).toMatchObject({
      state: 'idle',
      toolName: null
    })
    expect(gameAgentOf({ ...row, state: 'blocked', noLiveTerminal: true }, null).state).toBe('idle')
    // Why: a live row is never restored, so its own state stands whatever its terminal.
    expect(
      gameAgentOf({ ...row, restoredUnconfirmed: false, noLiveTerminal: true }, null).state
    ).toBe('waiting')
  })
})

describe('gameReviewOf', () => {
  it('keeps the provider review with its aggregate CI status', () => {
    expect(
      gameReviewOf({
        provider: 'gitlab',
        number: 7,
        title: 'Add game',
        url: 'https://gitlab.example/mr/7',
        state: 'open',
        status: 'failure'
      })
    ).toEqual({
      provider: 'gitlab',
      number: 7,
      title: 'Add game',
      url: 'https://gitlab.example/mr/7',
      state: 'open',
      ci: 'failure'
    })
  })

  it("keeps a GitHub PR's size and repository, and no size when one count is missing (ORCA-1702)", () => {
    const pr = {
      provider: 'github' as const,
      number: 41,
      title: 'Cards',
      url: 'https://github.com/o/r/pull/41',
      state: 'open' as const,
      status: 'success' as const,
      githubRepository: { owner: 'o', repo: 'r' }
    }

    expect(gameReviewOf({ ...pr, additions: 12, deletions: 3, changedFiles: 4 })).toMatchObject({
      diff: { additions: 12, deletions: 3, files: 4 },
      repo: 'o/r'
    })
    expect(gameReviewOf({ ...pr, additions: 12, deletions: 3 })).not.toHaveProperty('diff')
  })

  // Why: a reviewer's verdict counts only at the head it reviewed (ORCA-1515).
  it("keeps the PR's current head when the host sends one", () => {
    const mr = {
      provider: 'gitlab' as const,
      number: 7,
      title: 'Add game',
      url: 'https://gitlab.example/mr/7',
      state: 'open' as const,
      status: 'success' as const
    }
    expect(gameReviewOf({ ...mr, headSha: 'a1b2c3d4e5' })?.headSha).toBe('a1b2c3d4e5')
    expect(gameReviewOf(mr)).not.toHaveProperty('headSha')
  })

  it('has no review for an unsupported provider or none at all', () => {
    expect(gameReviewOf(null)).toBeNull()
    expect(
      gameReviewOf({
        provider: 'unsupported',
        number: 1,
        title: '',
        url: '',
        state: 'open',
        status: 'neutral'
      })
    ).toBeNull()
  })
})

describe('gameReviewOf mergeState', () => {
  const review = {
    provider: 'github' as const,
    number: 990,
    title: 'Game',
    url: 'https://github.com/o/r/pull/990',
    state: 'open' as const,
    status: 'success' as const
  }

  // ORCA-1103 #4: two accessory checks read ci success while GitHub still blocked the merge.
  it('keeps GitHub merge state apart from a green ci', () => {
    const out = gameReviewOf({ ...review, mergeStateStatus: 'BLOCKED' })
    expect(out?.ci).toBe('success')
    expect(out?.mergeState).toBe('blocked')
    expect(gameReviewOf({ ...review, mergeStateStatus: 'CLEAN' })?.mergeState).toBe('clean')
  })

  it('reads a state it does not know as unknown, never as clean', () => {
    expect(gameReviewOf({ ...review, mergeStateStatus: 'SOMETHING_NEW' })?.mergeState).toBe(
      'unknown'
    )
  })

  it('leaves the field out when the host sent none (older runtime or other provider)', () => {
    expect(gameReviewOf(review)).not.toHaveProperty('mergeState')
    expect(gameReviewOf({ ...review, mergeStateStatus: null })).not.toHaveProperty('mergeState')
  })
})

describe('gameReviewOf verdict', () => {
  const review = {
    provider: 'github' as const,
    number: 9,
    title: 'Game',
    url: 'https://github.com/o/r/pull/9',
    state: 'open' as const,
    status: 'success' as const
  }

  it('maps the host review decision to a verdict', () => {
    expect(gameReviewOf({ ...review, reviewDecision: 'APPROVED' })?.verdict).toBe('approved')
    expect(gameReviewOf({ ...review, reviewDecision: 'CHANGES_REQUESTED' })?.verdict).toBe(
      'changes_requested'
    )
    expect(gameReviewOf({ ...review, reviewDecision: 'REVIEW_REQUIRED' })?.verdict).toBe(
      'review_required'
    )
  })

  it('leaves the verdict out when the provider reports no decision', () => {
    expect(gameReviewOf({ ...review, reviewDecision: null })).not.toHaveProperty('verdict')
    expect(gameReviewOf(review)).not.toHaveProperty('verdict')
  })
})

describe('gameReviewOf perfect merge', () => {
  const merged = {
    provider: 'github' as const,
    number: 652,
    title: 'Game',
    url: 'https://github.com/o/r/pull/652',
    state: 'merged' as const,
    status: 'success' as const,
    ciHistory: [
      { headSha: 'aaa', ci: 'success' as const },
      { headSha: 'bbb', ci: 'success' as const }
    ],
    commentCount: 0,
    reopenCount: 0
  }

  it('carries the review facts and calls a clean merge perfect', () => {
    expect(gameReviewOf(merged)).toMatchObject({
      ciHistory: merged.ciHistory,
      commentCount: 0,
      reopenCount: 0,
      perfectMerge: true
    })
  })

  it('is not perfect after a red head, a review comment, a reopen or requested changes', () => {
    const red = [{ headSha: 'aaa', ci: 'failure' as const }, ...merged.ciHistory]
    expect(gameReviewOf({ ...merged, ciHistory: red })?.perfectMerge).toBe(false)
    expect(gameReviewOf({ ...merged, commentCount: 1 })?.perfectMerge).toBe(false)
    expect(gameReviewOf({ ...merged, reopenCount: 1 })?.perfectMerge).toBe(false)
    expect(gameReviewOf({ ...merged, reviewDecision: 'CHANGES_REQUESTED' })?.perfectMerge).toBe(
      false
    )
    expect(gameReviewOf({ ...merged, status: 'failure' })?.perfectMerge).toBe(false)
  })

  it('decides nothing before the merge or without every fact', () => {
    expect(gameReviewOf({ ...merged, state: 'open' })).not.toHaveProperty('perfectMerge')
    const { ciHistory: _ci, commentCount: _comments, reopenCount: _reopens, ...gitlab } = merged
    const unread = gameReviewOf({ ...gitlab, provider: 'gitlab' })
    expect(unread).not.toHaveProperty('perfectMerge')
    expect(unread).not.toHaveProperty('ciHistory')
    expect(gameReviewOf({ ...merged, reopenCount: undefined })).not.toHaveProperty('perfectMerge')
  })
})

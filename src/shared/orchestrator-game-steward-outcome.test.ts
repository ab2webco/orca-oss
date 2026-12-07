import { describe, expect, it } from 'vitest'
import type { GameReview } from './orchestrator-game-state'
import {
  gameStewardOutcomeOf,
  gameStewardReworksOf,
  isSameGameStewardOutcome,
  parseGameStewardOutcome,
  type GameStewardOutcome
} from './orchestrator-game-steward-outcome'

const URL = 'https://github.com/o/r/pull/7'
const [A, B, C] = ['aaaaaaa1', 'bbbbbbb2', 'ccccccc3']

const review = (over: Partial<GameReview> = {}): GameReview => ({
  provider: 'github',
  number: 7,
  title: 'feat',
  url: URL,
  state: 'open',
  ci: 'success',
  ...over
})

const outcome = (at: number, over: Partial<GameStewardOutcome> = {}): GameStewardOutcome => ({
  at,
  url: URL,
  state: 'open',
  redHeads: [],
  headSha: C,
  changesRequested: false,
  comments: 0,
  reopens: 0,
  ...over
})

describe('gameStewardOutcomeOf (ORCA-1605)', () => {
  it("keeps a GitHub PR's red heads, review and reopens", () => {
    const github = review({
      headSha: C,
      verdict: 'changes_requested',
      ciHistory: [
        { headSha: A, ci: 'failure' },
        { headSha: B, ci: 'success' },
        { headSha: C, ci: 'pending' }
      ],
      commentCount: 3,
      reopenCount: 1
    })
    expect(gameStewardOutcomeOf(github, 10)).toEqual(
      outcome(10, {
        redHeads: [A],
        changesRequested: true,
        comments: 3,
        reopens: 1
      })
    )
  })

  it("counts a GitLab MR's red head from its CI, with no thread or reopen count", () => {
    const gitlab = review({ provider: 'gitlab', headSha: B, ci: 'failure' })
    expect(gameStewardOutcomeOf(gitlab, 5)).toEqual(
      outcome(5, { redHeads: [B], headSha: B, comments: null, reopens: null })
    )
  })
})

describe('parseGameStewardOutcome (ORCA-1605)', () => {
  it('reads back what it wrote', () => {
    const one = outcome(3, { redHeads: [A], state: 'merged', comments: null })
    expect(parseGameStewardOutcome(JSON.parse(JSON.stringify(one)))).toEqual(one)
  })

  it('skips a line it cannot read and drops a head that is not a sha', () => {
    expect(parseGameStewardOutcome({ ...outcome(1), state: 'gone' })).toBeNull()
    expect(parseGameStewardOutcome({ ...outcome(1), comments: -1 })).toBeNull()
    expect(parseGameStewardOutcome({ ...outcome(1), redHeads: [A, 'x;rm'] })?.redHeads).toEqual([A])
  })

  it('compares two snapshots without their time', () => {
    expect(isSameGameStewardOutcome(outcome(1), outcome(2))).toBe(true)
    expect(isSameGameStewardOutcome(outcome(1), outcome(2, { comments: 1 }))).toBe(false)
  })
})

describe('gameStewardReworksOf (ORCA-1605)', () => {
  it('names each rework once, the first time a snapshot shows it', () => {
    const reworks = gameStewardReworksOf([
      outcome(1),
      outcome(2, { redHeads: [A] }),
      outcome(3, { redHeads: [A, B], comments: 2 }),
      outcome(4, { redHeads: [A, B], comments: 2, changesRequested: true }),
      outcome(5, {
        redHeads: [A, B],
        comments: 2,
        reopens: 1,
        state: 'merged'
      })
    ])
    expect(reworks.map(({ at, kind, ref }) => [at, kind, ref])).toEqual([
      [2, 'ci-red', A],
      [3, 'ci-red', B],
      [3, 'review-threads', '2'],
      [4, 'changes-requested', C],
      [5, 'reopened', '1']
    ])
  })

  // Why: the lead's and a member's reads of one PR can disagree for a poll.
  it('does not count a snapshot that flaps back as new rework', () => {
    const reworks = gameStewardReworksOf([
      outcome(1, { comments: 2, changesRequested: true }),
      outcome(2, { comments: 1 }),
      outcome(3, { comments: 2, changesRequested: true })
    ])
    expect(reworks.map((one) => one.kind)).toEqual(['changes-requested', 'review-threads'])
  })

  it('asks for changes again on a new head', () => {
    const reworks = gameStewardReworksOf([
      outcome(1, { changesRequested: true, headSha: A }),
      outcome(2, { changesRequested: true, headSha: B })
    ])
    expect(reworks.map((one) => one.ref)).toEqual([A, B])
  })
})

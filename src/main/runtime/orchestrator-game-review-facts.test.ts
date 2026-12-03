import { describe, expect, it } from 'vitest'

import type { HostedReviewInfo } from '../../shared/hosted-review'
import { gameMergeReadyOf } from '../../shared/orchestrator-game-merge-ready'
import { idleNextOf } from '../../shared/orchestrator-game-member-next'
import { gameReviewOf } from '../../shared/orchestrator-game-state'
import { reviewFactsOf, type PullRequestReviewFacts } from '../github/pull-request-review-facts'
import { withGameReviewFacts } from './orchestrator-game-review-facts'

const github: HostedReviewInfo = {
  provider: 'github',
  number: 652,
  title: 'Game',
  state: 'merged',
  url: 'https://github.com/o/r/pull/652',
  status: 'success',
  updatedAt: '2026-10-25T20:29:25Z',
  mergeable: 'UNKNOWN',
  headSha: 'bbb',
  githubRepository: { owner: 'o', repo: 'r' }
}

const facts: PullRequestReviewFacts = {
  ciHistory: [{ headSha: 'bbb', ci: 'success' }],
  commentCount: 0,
  reopenCount: 0
}

const reader = (value: PullRequestReviewFacts | null) => {
  const asked: { number: number; version: string; scope: string | undefined }[] = []
  return {
    asked,
    read: async (args: { number: number; version: string; executionScope?: string }) => {
      asked.push({ number: args.number, version: args.version, scope: args.executionScope })
      return value
    }
  }
}

describe('withGameReviewFacts', () => {
  it('adds the facts to a GitHub review, read once per PR version', async () => {
    const { asked, read } = reader(facts)

    expect(await withGameReviewFacts(github, { path: '/repo' }, read)).toEqual({
      ...github,
      ...facts
    })
    expect(asked).toEqual([
      { number: 652, version: '2026-10-25T20:29:25Z|bbb|success', scope: 'local' }
    ])
  })

  it('keeps a review without facts when the provider or repository cannot be read', async () => {
    const { asked, read } = reader(facts)
    const gitlab: HostedReviewInfo = { ...github, provider: 'gitlab' }
    const { githubRepository: _repository, ...unknownRepo } = github

    expect(await withGameReviewFacts(gitlab, { path: '/repo' }, read)).toEqual(gitlab)
    expect(await withGameReviewFacts(unknownRepo, { path: '/repo' }, read)).toEqual(unknownRepo)
    expect(await withGameReviewFacts(null, { path: '/repo' }, read)).toBeNull()
    expect(asked).toEqual([])
  })

  it('keeps the review as it was when the facts read fails', async () => {
    const { read } = reader(null)

    expect(
      await withGameReviewFacts(github, { path: '/repo', connectionId: 'ssh-1' }, read)
    ).toEqual(github)
  })
})

// ORCA-1553: #1616 read green from the rollup while PR Checks sat queued with no job, and its member reported it ready.
describe('game review CI while a workflow has not reported', () => {
  const open: HostedReviewInfo = { ...github, number: 1616, state: 'open', headSha: 'a380cd2f40' }
  const prChecks = (status: string) =>
    reviewFactsOf({
      data: {
        repository: {
          pullRequest: {
            reviewThreads: { totalCount: 0 },
            reopened: { totalCount: 0, filteredCount: 0 },
            forcePushes: { nodes: [] },
            commits: {
              nodes: [{ commit: { oid: 'a380cd2f40', statusCheckRollup: { state: 'SUCCESS' } } }]
            },
            head: {
              nodes: [
                {
                  commit: {
                    checkSuites: {
                      nodes: [
                        {
                          status: 'COMPLETED',
                          workflowRun: { databaseId: 1, workflow: { name: 'CodeQL' } }
                        },
                        {
                          status,
                          workflowRun: { databaseId: 47018287154, workflow: { name: 'PR Checks' } }
                        }
                      ]
                    }
                  }
                }
              ]
            }
          }
        }
      }
    })
  const gameReviewWith = async (status: string) => {
    const { read } = reader(prChecks(status))
    return gameReviewOf(await withGameReviewFacts(open, { path: '/repo' }, read))
  }

  it('reads pending and names the queued workflow, so neither member nor lead calls it ready', async () => {
    const review = await gameReviewWith('QUEUED')

    expect(review?.ci).toBe('pending')
    expect(review?.ciWaiting).toEqual(['PR Checks'])
    expect(idleNextOf(review ?? undefined)).toBe('wait for CI: PR Checks')
    expect(review && gameMergeReadyOf(review, undefined)).toEqual({
      verdict: 'blocked',
      blockedBy: 'ci',
      why: 'CI pending on PR #1616, waiting on PR Checks'
    })
  })

  it('reads success once that workflow finished green', async () => {
    const review = await gameReviewWith('COMPLETED')

    expect(review?.ci).toBe('success')
    expect(review).not.toHaveProperty('ciWaiting')
  })

  it('keeps a red rollup red while another workflow still waits', async () => {
    const { read } = reader(prChecks('QUEUED'))
    const review = gameReviewOf(
      await withGameReviewFacts({ ...open, status: 'failure' }, { path: '/repo' }, read)
    )

    expect(review?.ci).toBe('failure')
    expect(review).not.toHaveProperty('ciWaiting')
  })

  // Why: GitLab's pipeline status already counts a queued job, through the provider's own read.
  it("keeps another provider's aggregate status as the provider sent it", async () => {
    const gitlab: HostedReviewInfo = { ...open, provider: 'gitlab', status: 'pending' }
    const { asked, read } = reader(prChecks('QUEUED'))

    expect(gameReviewOf(await withGameReviewFacts(gitlab, { path: '/repo' }, read))?.ci).toBe(
      'pending'
    )
    expect(asked).toEqual([])
  })
})

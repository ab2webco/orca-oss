import { describe, expect, it } from 'vitest'
import { hostedReviewInfoFromGitHubPRInfo } from './hosted-review-github'
import type { PRInfo } from './github/pull-request-types'

const pr: PRInfo = {
  number: 41,
  title: 'Cards',
  state: 'open',
  url: 'https://github.com/o/r/pull/41',
  checksStatus: 'success',
  updatedAt: '2026-12-12T00:00:00Z',
  mergeable: 'MERGEABLE',
  prRepo: { owner: 'o', repo: 'r' }
}

describe('hostedReviewInfoFromGitHubPRInfo', () => {
  it("carries the PR's size with its repository, so the Team thread's card can show both (ORCA-1702)", () => {
    expect(
      hostedReviewInfoFromGitHubPRInfo({ ...pr, additions: 12, deletions: 3, changedFiles: 4 })
    ).toMatchObject({
      additions: 12,
      deletions: 3,
      changedFiles: 4,
      githubRepository: { owner: 'o', repo: 'r' }
    })
  })

  it('sends no size when GitHub returned only part of it', () => {
    const info = hostedReviewInfoFromGitHubPRInfo({ ...pr, additions: 12 })

    expect(info).not.toHaveProperty('additions')
    expect(info).not.toHaveProperty('changedFiles')
  })
})

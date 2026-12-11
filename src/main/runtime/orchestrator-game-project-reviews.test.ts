import { describe, expect, it } from 'vitest'

import { GAME_PROJECT_ITEMS_MAX } from '../../shared/orchestrator-game-project-work'
import { readGitHubReviews, type GameProjectReviewsPort } from './orchestrator-game-project-reviews'

const unused = async (): Promise<never> => {
  throw new Error('not expected')
}

describe('readGitHubReviews heads (ORCA-1700)', () => {
  it('lists the head branch of every open PR, past the items it keeps', async () => {
    const prs = Array.from({ length: GAME_PROJECT_ITEMS_MAX + 2 }, (_, at) => ({
      number: 1830 + at,
      title: `fix ${at}`,
      url: `https://github.com/o/r/pull/${1830 + at}`,
      ...(at === 1 ? {} : { branchName: `fabolivark/orca-${1830 + at}-fix` })
    }))
    const port: GameProjectReviewsPort = {
      githubPullRequests: async () => ({ repos: [{ owner: 'o', repo: 'r' }], items: prs }),
      githubChecks: async () => [],
      githubMergeable: async () => new Map(),
      githubMergeQueue: unused,
      githubBudgetLow: unused,
      gitlabMergeRequests: unused
    }

    const list = await readGitHubReviews(port, { owner: 'o', repo: 'r' })

    expect(list.items).toHaveLength(GAME_PROJECT_ITEMS_MAX)
    expect(list.heads).toEqual(prs.flatMap((pr) => (pr.branchName ? [pr.branchName] : [])))
    expect(list.heads).toContain(`fabolivark/orca-${1830 + GAME_PROJECT_ITEMS_MAX + 1}-fix`)
  })
})

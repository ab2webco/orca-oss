import { describe, expect, it } from 'vitest'
import { renderGameReviewBrief } from './orchestrator-game-review-brief'

const GITHUB = {
  ticket: 'CIN-12',
  ticketUrl: 'https://jira.example/browse/CIN-12',
  review: {
    provider: 'github' as const,
    number: 41,
    url: 'https://github.com/o/r/pull/41',
    headSha: 'a1b2c3d4e5f6'
  },
  branch: 'ana/cin-12'
}

describe('renderGameReviewBrief (ORCA-1516)', () => {
  it('pins the PR head through the host ref, so a fork PR is reachable too', () => {
    expect(renderGameReviewBrief(GITHUB)).toContain(
      'git fetch origin pull/41/head && git checkout --detach a1b2c3d4e5f6'
    )
    const gitlab = renderGameReviewBrief({
      ...GITHUB,
      review: {
        ...GITHUB.review,
        provider: 'gitlab',
        url: 'https://gitlab.com/g/p/-/merge_requests/41'
      }
    })
    expect(gitlab).toContain('git fetch origin merge-requests/41/head')
    expect(gitlab).toContain('glab mr diff 41')
  })

  it('falls back to the branch where the host has no PR ref', () => {
    const bitbucket = renderGameReviewBrief({
      ...GITHUB,
      review: { ...GITHUB.review, provider: 'bitbucket' }
    })
    expect(bitbucket).toContain('git fetch origin ana/cin-12 && git checkout --detach a1b2c3d4e5f6')
  })

  it('asks for what the gate needs and forbids touching the author branch', () => {
    const brief = renderGameReviewBrief(GITHUB)
    expect(brief).toContain('Ticket: CIN-12 https://jira.example/browse/CIN-12.')
    expect(brief).toContain('file:line')
    expect(brief).toContain('against the old code')
    expect(brief).toContain('act-on, consider, noted or dismissed')
    expect(brief).toContain('bot or tool comment')
    expect(brief).toContain("Never commit to, push to or force-push the author's branch")
  })
})

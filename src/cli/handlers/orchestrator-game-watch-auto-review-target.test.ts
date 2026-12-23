import { beforeEach, describe, expect, it, vi } from 'vitest'
import type { RuntimeClient } from '../runtime-client'
import { startReviewOf, startSecondReviewOf } from './orchestrator-game-watch'

const startGameReview = vi.hoisted(() => vi.fn())
const startGameCodexReview = vi.hoisted(() => vi.fn())

vi.mock('./orchestrator-game-review', () => ({ startGameReview }))
vi.mock('./orchestrator-game-codex-review', () => ({
  startGameCodexReview,
  gameCodexReviewDepsOf: () => ({})
}))

const CLAIMED = {
  ticket: 'CIN-12',
  url: 'https://github.com/koombea/cineco/pull/42',
  number: 42,
  headSha: 'f0e1d2c3b4a59687'
}
const client = {} as RuntimeClient

// Why the URL: the ticket names every open PR of its member, and a bare number can match PRs of two repos (ORCA-1774 F5).
describe('autoReview starts its reviewers on the PR it claimed, by URL', () => {
  beforeEach(() => {
    startGameReview.mockReset().mockResolvedValue({ reviewed: { where: 'on m1' } })
    startGameCodexReview
      .mockReset()
      .mockResolvedValue({ kind: 'codex', reviewed: { where: 'on m2' } })
  })

  it('names the PR by its URL to game review', async () => {
    await expect(startReviewOf(client, '/repo')(CLAIMED)).resolves.toEqual({ where: 'on m1' })

    expect(startGameReview).toHaveBeenCalledWith({
      client,
      cwd: '/repo',
      flags: new Map([['target', CLAIMED.url]])
    })
  })

  it('names the PR by its URL to the second review', async () => {
    await expect(startSecondReviewOf(client, '/repo')(CLAIMED)).resolves.toEqual({
      where: 'on m2',
      single: null
    })

    expect(startGameCodexReview.mock.calls[0]?.[0]).toEqual({
      client,
      cwd: '/repo',
      flags: new Map([['target', CLAIMED.url]])
    })
  })
})

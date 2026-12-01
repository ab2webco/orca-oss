import { describe, expect, it } from 'vitest'
import type { OrcaRuntimeService } from '../../orca-runtime'
import { RpcDispatcher } from '../dispatcher'
import { ORCHESTRATOR_GAME_REVIEW_START_METHODS } from './orchestrator-game-review-start'

const START = {
  url: 'https://gitlab.com/group/project/-/merge_requests/12',
  headSha: 'a1b2c3d4e5f6',
  dispatchId: 'ctx_reviewer'
}

function dispatcherWith(started: unknown[]) {
  const runtime = {
    getRuntimeId: () => 'runtime',
    recordGameReviewStart: async (review: unknown) => {
      started.push(review)
      return [review]
    }
  } as unknown as OrcaRuntimeService
  const dispatcher = new RpcDispatcher({ runtime, methods: ORCHESTRATOR_GAME_REVIEW_START_METHODS })
  return (params: unknown) =>
    dispatcher.dispatch({ id: 'r', authToken: 'test', method: 'game.reviewStarted', params })
}

describe('game.reviewStarted RPC (ORCA-1516)', () => {
  it("records the reviewer's dispatch on the PR head", async () => {
    const started: unknown[] = []

    await expect(dispatcherWith(started)(START)).resolves.toMatchObject({
      ok: true,
      result: { records: 1 }
    })
    expect(started).toEqual([START])
  })

  it('refuses what the verdict could never match: no dispatch, a non-http url or a non-sha head', async () => {
    const started: unknown[] = []
    const send = dispatcherWith(started)

    await expect(send({ ...START, dispatchId: '' })).resolves.toMatchObject({ ok: false })
    await expect(send({ ...START, url: 'ssh://git@host/pr/1' })).resolves.toMatchObject({
      ok: false
    })
    await expect(send({ ...START, headSha: 'main' })).resolves.toMatchObject({ ok: false })
    expect(started).toEqual([])
  })
})

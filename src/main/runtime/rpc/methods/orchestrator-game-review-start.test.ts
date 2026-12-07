import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { GameAutoReviewClaims } from '../../orchestrator-game-auto-review-claims'
import type { OrcaRuntimeService } from '../../orca-runtime'
import { RpcDispatcher } from '../dispatcher'
import { ORCHESTRATOR_GAME_REVIEW_START_METHODS } from './orchestrator-game-review-start'

const START = {
  url: 'https://gitlab.com/group/project/-/merge_requests/12',
  headSha: 'a1b2c3d4e5f6',
  dispatchId: 'ctx_reviewer'
}

function dispatcherWith(started: unknown[], method = 'game.reviewStarted') {
  const runtime = {
    getRuntimeId: () => 'runtime',
    recordGameReviewStart: async (review: unknown) => {
      started.push(review)
      return [review]
    },
    claimGameAutoReview: async (head: unknown) => {
      started.push(head)
      return started.length === 1
    }
  } as unknown as OrcaRuntimeService
  const dispatcher = new RpcDispatcher({ runtime, methods: ORCHESTRATOR_GAME_REVIEW_START_METHODS })
  return (params: unknown) => dispatcher.dispatch({ id: 'r', authToken: 'test', method, params })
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

  it('records the reviewer kind whose findings the lead triages, and refuses an unknown one (ORCA-1600)', async () => {
    const started: unknown[] = []
    const send = dispatcherWith(started)

    await expect(send({ ...START, reviewer: 'single' })).resolves.toMatchObject({ ok: true })
    await expect(send({ ...START, reviewer: 'gemini' })).resolves.toMatchObject({ ok: false })
    expect(started).toEqual([{ ...START, reviewer: 'single' }])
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

describe('game.autoReviewClaim RPC (ORCA-1520)', () => {
  it("answers the runtime's claim on the PR head, and refuses a head a verdict could never match", async () => {
    const claimed: unknown[] = []
    const claim = dispatcherWith(claimed, 'game.autoReviewClaim')
    const head = { url: START.url, headSha: START.headSha }

    await expect(claim(head)).resolves.toMatchObject({ ok: true, result: { claimed: true } })
    await expect(claim(head)).resolves.toMatchObject({ ok: true, result: { claimed: false } })
    await expect(claim({ ...head, headSha: 'main' })).resolves.toMatchObject({ ok: false })
    expect(claimed).toEqual([head, head])
  })

  it('gives one of two lead watches claiming the same head at once the go', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'orca-auto-review-rpc-'))
    const claims = new GameAutoReviewClaims(() => dir)
    const runtime = {
      getRuntimeId: () => 'runtime',
      claimGameAutoReview: (head: { url: string; headSha: string }) => claims.claim(head)
    } as unknown as OrcaRuntimeService
    const dispatcher = new RpcDispatcher({
      runtime,
      methods: ORCHESTRATOR_GAME_REVIEW_START_METHODS
    })
    const params = { url: START.url, headSha: START.headSha }
    const watch = (id: string) =>
      dispatcher.dispatch({ id, authToken: 'test', method: 'game.autoReviewClaim', params })

    try {
      const answers = await Promise.all([watch('a'), watch('b')])
      expect(
        answers.map((one) => (one as { result: { claimed: boolean } }).result.claimed).sort()
      ).toEqual([false, true])
    } finally {
      rmSync(dir, { recursive: true, force: true })
    }
  })
})

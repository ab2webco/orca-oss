import { z } from 'zod'
import { WorkerReviewSchema } from '../../orchestration/worker-done-envelope'
import { defineMethod, type RpcMethod } from '../core'
import { requiredString } from '../schemas'

// Why the envelope's own url and sha rules: the start and the verdict must key the same record.
const GameReviewStartParams = z.object({
  url: WorkerReviewSchema.shape.url,
  headSha: WorkerReviewSchema.shape.headSha,
  dispatchId: requiredString('Missing dispatchId')
})

const GameAutoReviewClaimParams = GameReviewStartParams.pick({ url: true, headSha: true })

/** `orca game review` records its reviewer's dispatch, so the PR's gate reads running until the verdict (ORCA-1516). */
export const ORCHESTRATOR_GAME_REVIEW_START_METHODS: RpcMethod[] = [
  defineMethod({
    name: 'game.reviewStarted',
    params: GameReviewStartParams,
    handler: async (params, { runtime }) => ({
      records: (await runtime.recordGameReviewStart(params)).length
    })
  }),
  // Why on the runtime: two lead watches, or one after a restart, must not both start a reviewer (ORCA-1520).
  defineMethod({
    name: 'game.autoReviewClaim',
    params: GameAutoReviewClaimParams,
    handler: async (params, { runtime }) => ({
      claimed: await runtime.claimGameAutoReview(params)
    })
  })
]

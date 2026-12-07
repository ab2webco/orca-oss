import { z } from 'zod'
import { WorkerReviewSchema } from '../../orchestration/worker-done-envelope'
import { defineMethod, type RpcMethod } from '../core'
import { requiredString } from '../schemas'
import { GAME_TRIAGE_DECISIONS } from '../../../../shared/orchestrator-game-review-triage'
import { GAME_TRIAGED_REVIEWERS } from '../../../../shared/orchestrator-game-review-gate'

// Why the envelope's own url and sha rules: the start and the verdict must key the same record.
const GameReviewStartParams = z.object({
  url: WorkerReviewSchema.shape.url,
  headSha: WorkerReviewSchema.shape.headSha,
  dispatchId: requiredString('Missing dispatchId'),
  // Why optional: an older CLI starts its reviewer without it, as the default kind.
  reviewer: z.enum(GAME_TRIAGED_REVIEWERS).optional()
})

const GameAutoReviewClaimParams = GameReviewStartParams.pick({ url: true, headSha: true })

const GameReviewTriageParams = GameAutoReviewClaimParams.extend({
  findings: z
    .array(
      z.object({
        id: z.string().regex(/^F[1-9]\d{0,2}$/, 'finding id must be like F1'),
        decision: z.enum(GAME_TRIAGE_DECISIONS),
        reason: z.string().trim().min(1, 'Missing reason').max(500)
      })
    )
    .min(1, 'Missing findings')
})

/** `orca game review` records its reviewer's dispatch, so the PR's gate reads running until the verdict (ORCA-1516). */
export const ORCHESTRATOR_GAME_REVIEW_START_METHODS: RpcMethod[] = [
  defineMethod({
    name: 'game.reviewStarted',
    params: GameReviewStartParams,
    handler: async (params, { runtime }) => ({
      records: (await runtime.recordGameReviewStart(params)).length
    })
  }),
  defineMethod({
    name: 'game.reviewTriage',
    params: GameReviewTriageParams,
    handler: async (params, { runtime }) => ({
      record: await runtime.recordGameReviewTriage(params)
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

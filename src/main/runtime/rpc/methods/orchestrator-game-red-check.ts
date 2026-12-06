import { z } from 'zod'
import { WorkerReviewSchema } from '../../orchestration/worker-done-envelope'
import { defineMethod, type RpcMethod } from '../core'

const GameRedCheckParams = z.object({ url: WorkerReviewSchema.shape.url })

/** `orca game red-check`: the lead's Orca reads CI's per-test proof and keeps it at the PR head (ORCA-1596). */
export const ORCHESTRATOR_GAME_RED_CHECK_METHODS: RpcMethod[] = [
  defineMethod({
    name: 'game.redCheck',
    params: GameRedCheckParams,
    handler: async ({ url }, { runtime }) => runtime.runGameRedCheck(url)
  })
]

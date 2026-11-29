import { z } from 'zod'
import { defineMethod, type RpcMethod } from '../core'

const GameLaunchCancelParams = z.object({
  worktreeId: z.string().optional(),
  terminalHandle: z.string().optional(),
  /** A ticket, task id or dispatch id. */
  key: z.string().min(1).max(200)
})

/** `game cancel-launch` (ORCA-1480); an older host answers method_not_found. */
export const ORCHESTRATOR_GAME_LAUNCH_CANCEL_METHODS: RpcMethod[] = [
  defineMethod({
    name: 'game.launchCancel',
    params: GameLaunchCancelParams,
    handler: async (params, { runtime }) =>
      runtime.cancelGameLaunch({
        worktreeId: params.worktreeId,
        terminalHandle: params.terminalHandle,
        key: params.key
      })
  })
]

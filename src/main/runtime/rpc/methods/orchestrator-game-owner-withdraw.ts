import { z } from 'zod'
import { defineMethod, type RpcMethod } from '../core'
import { GAME_OWNER_WITHDRAW_REASON_MAX } from '../../../../shared/orchestrator-game-owner-withdrawal-record'

const GameOwnerWithdrawParams = z.object({
  worktreeId: z.string().optional(),
  terminalHandle: z.string().optional(),
  id: z.string().min(1).max(40),
  reason: z.string().max(GAME_OWNER_WITHDRAW_REASON_MAX).optional()
})

/** `game withdraw-owner` (ORCA-1486); an older host answers method_not_found. */
export const ORCHESTRATOR_GAME_OWNER_WITHDRAW_METHODS: RpcMethod[] = [
  defineMethod({
    name: 'game.ownerWithdraw',
    params: GameOwnerWithdrawParams,
    handler: async (params, { runtime }) =>
      runtime.getGameBoard().closer.withdraw({
        worktreeId: params.worktreeId,
        terminalHandle: params.terminalHandle,
        id: params.id,
        reason: params.reason
      })
  })
]

import { z } from 'zod'
import { defineMethod, type RpcMethod } from '../core'
import { GAME_OWNER_QUESTION_TEXT_MAX } from '../../../../shared/orchestrator-game-owner-questions'

const GameOwnerPostParams = z.object({
  worktreeId: z.string().optional(),
  terminalHandle: z.string().optional(),
  text: z.string().trim().min(1).max(GAME_OWNER_QUESTION_TEXT_MAX),
  ticket: z.string().max(40).optional(),
  // Why gated: an older host strips `to` and posts to the lead; clients send it only on game.team-mentions.v1.
  to: z.string().trim().min(1).max(80).optional()
})

/** The person writes in the Team thread (ORCA-1702); an older host answers method_not_found. */
export const ORCHESTRATOR_GAME_OWNER_POST_METHODS: RpcMethod[] = [
  defineMethod({
    name: 'game.ownerPost',
    params: GameOwnerPostParams,
    handler: async (params, { runtime }) =>
      runtime.getGameOwnerPoster().post({
        worktreeId: params.worktreeId,
        terminalHandle: params.terminalHandle,
        text: params.text,
        ticket: params.ticket,
        to: params.to
      })
  })
]

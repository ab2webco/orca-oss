import { z } from 'zod'
import { GAME_HANDOFF_TEXT_MAX } from '../../orchestrator-game-lead-handoffs'
import { defineMethod, type RpcMethod } from '../core'

const GameHandoffSaveParams = z.object({
  worktreeId: z.string().optional(),
  terminalHandle: z.string().optional(),
  text: z.string().trim().min(1).max(GAME_HANDOFF_TEXT_MAX)
})

/** The lead's handoff, written on its Orca host (ORCA-1338); an older host answers method_not_found. */
export const ORCHESTRATOR_GAME_HANDOFF_METHODS: RpcMethod[] = [
  defineMethod({
    name: 'game.handoffSave',
    params: GameHandoffSaveParams,
    handler: async ({ text, ...caller }, { runtime }) =>
      runtime.getGameLeadHandoffs().save(caller, text)
  })
]

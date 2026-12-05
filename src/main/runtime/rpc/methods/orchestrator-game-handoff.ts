import { z } from 'zod'
import { GAME_HANDOFF_TEXT_MAX } from '../../orchestrator-game-lead-handoffs'
import { defineMethod, type RpcMethod } from '../core'

const GameHandoffSaveParams = z.object({
  worktreeId: z.string().optional(),
  terminalHandle: z.string().optional(),
  text: z.string().trim().min(1).max(GAME_HANDOFF_TEXT_MAX)
})

/** The lead's handoff and its rotation to a fresh lead, on its Orca host (ORCA-1338). */
export const ORCHESTRATOR_GAME_HANDOFF_METHODS: RpcMethod[] = [
  defineMethod({
    name: 'game.handoffSave',
    params: GameHandoffSaveParams,
    handler: async ({ text, ...caller }, { runtime }) =>
      runtime.getGameLeadHandoffs().save(caller, text)
  }),
  // Why a new method: an older host answers method_not_found, and the CLI says to rotate by hand.
  defineMethod({
    name: 'game.rotateLead',
    params: z.object({ worktreeId: z.string().optional(), terminalHandle: z.string().optional() }),
    handler: async (caller, { runtime, signal }) => {
      const rotation = await runtime.rotateGameLead(caller, signal)
      if (rotation === null) {
        throw new Error("Only the project's live lead can rotate it, from its own pane.")
      }
      return rotation
    }
  })
]

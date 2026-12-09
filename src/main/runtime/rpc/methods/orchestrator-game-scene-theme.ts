import { z } from 'zod'
import { defineMethod, type RpcMethod } from '../core'

// Why null: it clears this machine's choice; an absent theme only reads it.
const GameSceneThemeParams = z.object({
  theme: z.string().trim().min(1).max(64).nullable().optional(),
  worktreeId: z.string().optional(),
  terminalHandle: z.string().optional()
})

export const ORCHESTRATOR_GAME_SCENE_THEME_METHODS: RpcMethod[] = [
  defineMethod({
    name: 'game.sceneTheme',
    params: GameSceneThemeParams,
    handler: async (params, { runtime }) =>
      runtime.orchestratorGameSceneTheme({
        theme: params.theme,
        worktreeId: params.worktreeId,
        terminalHandle: params.terminalHandle
      })
  })
]

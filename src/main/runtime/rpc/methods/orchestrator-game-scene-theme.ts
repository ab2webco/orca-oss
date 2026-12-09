import { z } from 'zod'
import { defineMethod, type RpcMethod } from '../core'
import { readPluginGameSceneSources } from '../../../plugins/plugin-game-scene-sources'
import { orchestratorGameScenesOf } from '../../../../shared/orchestrator-game-scene'

// Why null: it clears this machine's choice; an absent theme only reads it.
const GameSceneThemeParams = z.object({
  theme: z.string().trim().min(1).max(64).nullable().optional(),
  worktreeId: z.string().optional(),
  terminalHandle: z.string().optional()
})

const GameSceneThemesParams = z.object({ sceneId: z.string().min(1).max(600) })

/** A plugin scene's theme names, or null when no running plugin serves it (Settings, ORCA-715). */
async function pluginSceneThemesOf(sceneId: string) {
  const sources = await readPluginGameSceneSources().catch(() => [])
  const scene = orchestratorGameScenesOf(sources).scenes.find((one) => one.id === sceneId)
  return { themes: scene ? (scene.definition.themes ?? []).map(({ name }) => ({ name })) : null }
}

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
  }),
  defineMethod({
    name: 'game.sceneThemes',
    params: GameSceneThemesParams,
    handler: async (params) => pluginSceneThemesOf(params.sceneId)
  })
]

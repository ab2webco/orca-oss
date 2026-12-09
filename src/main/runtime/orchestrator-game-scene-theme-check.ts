import { readSceneFileOrCarried, type SceneFileWorktree } from './orchestrator-game-scene-file-read'
import type { CarriedGameScene } from './orchestrator-game-carried-scene'
import { readPluginGameSceneSources } from '../plugins/plugin-game-scene-sources'
import {
  DEFAULT_ORCHESTRATOR_GAME_CONFIG,
  type ResolvedOrchestratorGameConfig
} from '../../shared/orchestrator-game-config'
import {
  orchestratorGameScenePublishedOf,
  orchestratorGameScenesOf
} from '../../shared/orchestrator-game-scene'
import { sceneThemeWarningsOf } from '../../shared/orchestrator-game-scene-theme'

/**
 * Why a refusal here and only a warning in game state: a typo typed now is fixed at once, while
 * a choice already stored must keep drawing the rotation. Resolves the scene as game state does,
 * including one a lead carries to a member's worktree.
 */
export async function sceneThemeRefusalOf(
  theme: string,
  resolved: ResolvedOrchestratorGameConfig,
  worktree: SceneFileWorktree | null,
  readCarried: () => Promise<CarriedGameScene | null>
): Promise<string | null> {
  const [sources, sceneFile] = await Promise.all([
    readPluginGameSceneSources().catch(() => []),
    readSceneFileOrCarried(resolved, worktree, readCarried)
  ])
  const scenes = orchestratorGameScenesOf(sources).scenes
  const sceneId = sceneFile?.scene
    ? sceneFile.scene.id
    : sceneFile?.warning === undefined
      ? resolved.config.scene
      : DEFAULT_ORCHESTRATOR_GAME_CONFIG.scene
  const list = (sceneFile?.scene ? [sceneFile.scene, ...scenes] : scenes).map(
    orchestratorGameScenePublishedOf
  )
  const [warning] = sceneThemeWarningsOf(theme, sceneId, list)
  return warning === undefined
    ? null
    : `${warning.replace(/; drawing the theme of the day$/, '')}. Name one of its themes, plain for its plain look, or none for the day rotation.`
}

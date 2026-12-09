import { useEffect, useState } from 'react'
import type { isOrchestratorGameSceneThemeKnown } from '../../../../shared/orchestrator-game-scene'
import { SCENES } from '../../../../../resources/claude-plugins/orca-game/hooks/scenes/index'
import { callRuntimeRpc } from '@/runtime/runtime-rpc-client'
import type { SceneFileState } from './use-orchestrator-game-scene-file'

/** A scene's themes as the runtime's matcher reads them; null while Settings cannot read the scene. */
export type SceneThemeList = NonNullable<Parameters<typeof isOrchestratorGameSceneThemeKnown>[0]>

const SCENE_THEMES_TIMEOUT_MS = 5_000

/** The project's scene's themes: a built-in's own, a scene file's once read, a running plugin's from the host. */
export function useOrchestratorGameSceneThemes(args: {
  scene: string
  sceneFile: string | null
  file: SceneFileState | null
}): SceneThemeList | null {
  const isPlugin = args.sceneFile === null && !Object.hasOwn(SCENES, args.scene)
  const [plugin, setPlugin] = useState<{ scene: string; themes: SceneThemeList | null } | null>(
    null
  )
  useEffect(() => {
    if (!isPlugin) {
      return
    }
    let live = true
    // Why null on any failure: an older host, a stopped plugin or a timeout must not read as "no such theme".
    void callRuntimeRpc<{ themes: SceneThemeList | null }>(
      { kind: 'local' },
      'game.sceneThemes',
      { sceneId: args.scene },
      { timeoutMs: SCENE_THEMES_TIMEOUT_MS }
    )
      .then((result) => result.themes ?? null)
      .catch(() => null)
      .then((themes) => {
        if (live) {
          setPlugin({ scene: args.scene, themes })
        }
      })
    return () => {
      live = false
    }
  }, [isPlugin, args.scene])
  if (args.sceneFile !== null) {
    return args.file?.status === 'ok' ? (args.file.definition.themes ?? []) : null
  }
  if (!isPlugin) {
    return SCENES[args.scene]!.themes ?? []
  }
  return plugin?.scene === args.scene ? plugin.themes : null
}

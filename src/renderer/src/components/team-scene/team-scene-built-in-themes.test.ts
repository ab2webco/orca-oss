import { describe, expect, it } from 'vitest'
import { SCENES } from '../../../../../resources/claude-plugins/orca-game/hooks/scenes/index'
import { ORCHESTRATOR_GAME_BUILT_IN_SCENE_THEMES } from '../../../../shared/orchestrator-game-scene-theme'

describe("Orca's copy of the built-in scenes' theme names", () => {
  // Why: game state warns about an unknown sceneTheme from this copy, so it must match what Pixel draws.
  it("lists each built-in scene's theme names in every language, as the mod's scenes do", () => {
    const fromMod = Object.fromEntries(
      Object.entries(SCENES).map(([id, scene]) => [
        id,
        (scene.themes ?? []).flatMap((theme) =>
          typeof theme.name === 'string' ? [theme.name] : Object.values(theme.name)
        )
      ])
    )
    expect(ORCHESTRATOR_GAME_BUILT_IN_SCENE_THEMES).toEqual(fromMod)
  })
})

import { describe, expect, it } from 'vitest'
import type { OrchestratorGameSceneExtension } from './orchestrator-game-scene'
import { sceneThemeWarningsOf } from './orchestrator-game-scene-theme'

const carriedWith = (themes?: { name: string | Record<string, string> }[]) =>
  [
    {
      id: 'acme.pack/space',
      pluginId: 'acme.pack',
      definition: { id: 'acme.pack/space', ...(themes ? { themes } : {}) }
    }
  ] as unknown as OrchestratorGameSceneExtension[]

describe('the warning for a scene theme the drawn scene lacks', () => {
  it('stays quiet for no choice, plain, or a theme the scene has in any language and case', () => {
    for (const choice of [null, 'plain', ' PLAIN ', 'Autumn', 'otoño', 'FROST']) {
      expect(sceneThemeWarningsOf(choice, 'quest', [])).toEqual([])
    }
    expect(sceneThemeWarningsOf('Lunar', 'jrpg', [])).toEqual([])
  })

  it("names a misspelled theme and the scene's own, since the band keeps the day rotation", () => {
    expect(sceneThemeWarningsOf('Autum', 'quest', [])).toEqual([
      'orchestratorGame.sceneTheme Autum is not a theme of scene quest (it has Autumn, Otoño, Frost, Escarcha); drawing the theme of the day'
    ])
    // Why: each scene has its own themes, so Quest's Autumn is unknown to Vigilante.
    expect(sceneThemeWarningsOf('Autumn', 'vigilante', [])).toHaveLength(1)
  })

  it("reads a carried scene's themes, and Quest's for a scene the mod would replace with Quest", () => {
    expect(
      sceneThemeWarningsOf('Nebula', 'acme.pack/space', carriedWith([{ name: { en: 'Nebula' } }]))
    ).toEqual([])
    expect(sceneThemeWarningsOf('Nebula', 'acme.pack/space', carriedWith())).toEqual([
      'orchestratorGame.sceneTheme Nebula is not a theme of scene acme.pack/space (it has none); drawing the theme of the day'
    ])
    expect(sceneThemeWarningsOf('Autumn', 'acme.pack/gone', [])).toEqual([])
    expect(sceneThemeWarningsOf('Nebula', 'constructor', [])[0]).toContain('scene quest')
  })
})

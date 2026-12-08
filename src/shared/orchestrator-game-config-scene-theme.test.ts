import { describe, expect, it } from 'vitest'
import {
  parseOrchestratorGameLayer,
  resolveOrchestratorGameConfig
} from './orchestrator-game-config'
import { orchestratorGameSceneIssues } from './orchestrator-game-scene'
import { ORCHESTRATOR_GAME_SCENE_TEMPLATE } from './orchestrator-game-scene-authoring'

const sceneTextWith = (themes: unknown): string =>
  JSON.stringify({ ...JSON.parse(ORCHESTRATOR_GAME_SCENE_TEMPLATE), themes })

describe('orchestratorGame.sceneTheme', () => {
  it('reads a trimmed name from orca.yaml and refuses an empty or overlong one', () => {
    expect(parseOrchestratorGameLayer({ sceneTheme: ' Autumn ' })).toEqual({
      layer: { sceneTheme: 'Autumn' },
      warnings: []
    })
    for (const bad of ['', '  ', 7, 'x'.repeat(65)]) {
      const parsed = parseOrchestratorGameLayer({ sceneTheme: bad })
      expect(parsed.layer.sceneTheme).toBeUndefined()
      expect(parsed.warnings).toEqual([
        'orchestratorGame.sceneTheme must be a theme name or plain, at most 64 characters'
      ])
    }
  })

  it("keeps the day rotation when no layer sets it, and lets this machine win over orca.yaml's", () => {
    expect(resolveOrchestratorGameConfig({}).sceneTheme).toBeNull()
    expect(resolveOrchestratorGameConfig({ project: { sceneTheme: 'Autumn' } }).sceneTheme).toBe(
      'Autumn'
    )
    expect(
      resolveOrchestratorGameConfig({
        project: { sceneTheme: 'Autumn' },
        local: { sceneTheme: 'plain' }
      }).sceneTheme
    ).toBe('plain')
  })

  it('reads it only from the project layers, since a theme name belongs to one scene', () => {
    const resolved = resolveOrchestratorGameConfig({ global: { sceneTheme: 'Autumn' } })
    expect(resolved.sceneTheme).toBeNull()
    expect(resolved.warnings).toEqual([
      'orchestratorGame.sceneTheme is read only from orca.yaml or the project Settings'
    ])
  })
})

describe('the reserved theme name plain', () => {
  const look = { ground: '#ffffff' }

  it('is refused for a theme in any language and any case', () => {
    for (const name of ['plain', ' Plain ', { en: 'Clear', es: 'PLAIN' }]) {
      expect(orchestratorGameSceneIssues(sceneTextWith([{ name, weight: 1, look }]))).toEqual([
        `themes.0.name: "plain" is reserved for the scene's plain look`
      ])
    }
  })

  it('leaves other names alone', () => {
    expect(
      orchestratorGameSceneIssues(sceneTextWith([{ name: 'Plains', weight: 1, look }]))
    ).toEqual([])
  })
})

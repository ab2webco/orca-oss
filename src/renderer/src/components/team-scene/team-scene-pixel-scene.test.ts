import { describe, expect, it } from 'vitest'
import { QUEST_SCENE } from '../../../../../resources/claude-plugins/orca-game/hooks/scenes/quest'
import { JRPG_SCENE } from '../../../../../resources/claude-plugins/orca-game/hooks/scenes/jrpg'
import type { OrchestratorGameSceneExtension } from '../../../../shared/orchestrator-game-scene'
import { teamScenePixelSceneOf } from './team-scene-pixel-scene'

const NOON_UTC = Date.UTC(2026, 10, 6, 12)

describe('teamScenePixelSceneOf', () => {
  it('draws a built-in scene by its id', () => {
    const scene = teamScenePixelSceneOf({
      sceneId: JRPG_SCENE.id,
      nowMs: NOON_UTC,
      timezone: 'UTC'
    })
    expect(scene.id).toBe(JRPG_SCENE.id)
  })

  it('draws a plugin or file scene from the definitions game state carries', () => {
    const definition = { ...QUEST_SCENE, id: 'acme.pack/night' }
    const extension = {
      id: 'acme.pack/night',
      pluginId: 'acme.pack',
      definition
    } as unknown as OrchestratorGameSceneExtension
    const scene = teamScenePixelSceneOf({
      sceneId: 'acme.pack/night',
      extensions: { scenes: [extension] },
      nowMs: NOON_UTC,
      timezone: 'UTC'
    })
    expect(scene.id).toBe('acme.pack/night')
  })

  it("wears the project's chosen theme every day, and the day's theme without one", () => {
    const groundOn = (day: number, theme?: string) =>
      teamScenePixelSceneOf({
        sceneId: QUEST_SCENE.id,
        nowMs: NOON_UTC + day * 86_400_000,
        timezone: 'UTC',
        theme
      }).looks.working.ground
    const week = [0, 1, 2, 3, 4, 5]
    expect(new Set(week.map((day) => groundOn(day, 'autumn'))).size).toBe(1)
    expect(groundOn(0, 'Otoño')).toBe(groundOn(0, 'autumn'))
    expect(groundOn(0, 'autumn')).not.toBe(QUEST_SCENE.looks.working.ground)
    expect(new Set(week.map((day) => groundOn(day, 'plain')))).toEqual(
      new Set([QUEST_SCENE.looks.working.ground])
    )
    expect(new Set(week.map((day) => groundOn(day))).size).toBeGreaterThan(1)
  })

  it('falls back to Quest for a scene an older host did not send', () => {
    const scene = teamScenePixelSceneOf({
      sceneId: 'acme.pack/gone',
      nowMs: NOON_UTC,
      timezone: 'UTC'
    })
    expect(scene.id).toBe(QUEST_SCENE.id)
  })
})

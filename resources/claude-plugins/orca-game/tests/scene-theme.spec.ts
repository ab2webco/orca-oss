import { describe, expect, it } from 'vitest'

import { dayOf } from '../hooks/hd-daylight'
import { mix } from '../hooks/pixel-canvas'
import type { ScenePhase } from '../hooks/scenes/index'
import { sceneDefinitionOf } from '../hooks/scenes/scene-shape'
import { themedSceneOf, themeOfDay } from '../hooks/scenes/scene-theme'
import { DEFAULT_GAME_CONFIG, effectiveConfigOf, gameConfigOfEnv } from '../hooks/game-config'
import { ORCHESTRATOR_GAME_SCENE_TEMPLATE } from '../../../../src/shared/orchestrator-game-scene-authoring'

const PHASES: readonly ScenePhase[] = ['working', 'docs', 'build', 'verify', 'pr', 'handoff']
const DUSK = { name: 'Dusk', weight: 0.5, look: { skyTop: '#ff0000', far: 0x0000ff } }
const FROST = { name: { en: 'Frost', es: 'Escarcha' }, weight: 1, look: { ground: '#ffffff' } }

const sceneJson = (themes?: unknown): Record<string, unknown> => {
  const { themes: _template, ...json } = JSON.parse(ORCHESTRATOR_GAME_SCENE_TEMPLATE) as Record<
    string,
    unknown
  >
  return themes === undefined ? json : { ...json, themes }
}

const sceneWith = (themes?: unknown) => {
  const scene = sceneDefinitionOf(sceneJson(themes), 'file:themed.json')
  if (scene === undefined) {
    throw new Error('scene did not parse')
  }
  return scene
}

describe('scene themes in the scene file', () => {
  it('reads valid themes, colors as numbers', () => {
    expect(sceneWith([DUSK, FROST]).themes).toEqual([
      { name: 'Dusk', weight: 0.5, look: { skyTop: 0xff0000, far: 0x0000ff } },
      { name: { en: 'Frost', es: 'Escarcha' }, weight: 1, look: { ground: 0xffffff } }
    ])
  })

  it('keeps a scene without themes exactly as before', () => {
    const scene = sceneWith()
    expect(scene.themes).toBeUndefined()
    expect(themedSceneOf(scene, 20_000)).toBe(scene)
  })

  it('leaves bad themes out and still draws the scene', () => {
    for (const bad of [
      'dusk',
      [],
      [{ ...DUSK, weight: 2 }],
      [{ ...DUSK, look: { far: 'blue' } }],
      [{ ...DUSK, look: {} }],
      [{ weight: 0.5, look: { far: '#000000' } }]
    ]) {
      const scene = sceneDefinitionOf(sceneJson(bad), 'file:bad.json')
      expect(scene?.looks.working).toBeDefined()
      expect(scene?.themes).toBeUndefined()
    }
  })
})

describe('the theme of the day', () => {
  it('rotates through the plain look and each theme, one per day, the same on the same day', () => {
    const scene = sceneWith([DUSK, FROST])
    const week = Array.from({ length: 6 }, (_, day) => themeOfDay(scene, 100 + day)?.weight ?? 0)
    expect(new Set(week)).toEqual(new Set([0, 0.5, 1]))
    expect(week.slice(0, 3)).toEqual(week.slice(3))
    expect(themeOfDay(scene, 101)).toEqual(themeOfDay(scene, 101))
  })

  it('mixes the theme into every phase by its weight, only the colors it names', () => {
    const scene = sceneWith([DUSK])
    const day = [0, 1].find((one) => themeOfDay(scene, one) !== undefined) ?? 0
    const themed = themedSceneOf(scene, day)
    for (const phase of PHASES) {
      const plain = scene.looks[phase]
      expect(themed.looks[phase]).toEqual({
        ...plain,
        skyTop: mix(plain.skyTop, 0xff0000, 0.5),
        far: mix(plain.far, 0x0000ff, 0.5)
      })
    }
    expect(themed.costumes).toBe(scene.costumes)
  })

  it('shows the plain look until the clock is read', () => {
    const scene = sceneWith([DUSK])
    expect(themedSceneOf(scene, undefined)).toBe(scene)
  })
})

describe("the project's chosen theme", () => {
  const WEEK = Array.from({ length: 7 }, (_, day) => 200 + day)
  const groundsOver = (choice: string | undefined): Set<number> => {
    const scene = sceneWith([DUSK, FROST])
    return new Set(WEEK.map((day) => themedSceneOf(scene, day, choice).looks.working.ground))
  }
  const plainGround = (): number => sceneWith().looks.working.ground
  const frostGround = (): number => mix(plainGround(), 0xffffff, 1)

  it('wears the named theme every day, by any of its names and in any case', () => {
    for (const choice of ['Frost', 'frost', ' ESCARCHA ']) {
      expect(groundsOver(choice)).toEqual(new Set([frostGround()]))
    }
  })

  it('pins the plain look with plain, even before the clock is read', () => {
    const scene = sceneWith([DUSK, FROST])
    expect(groundsOver('Plain')).toEqual(new Set([plainGround()]))
    expect(themedSceneOf(scene, undefined, 'plain')).toBe(scene)
  })

  it('wears a named theme before the clock is read', () => {
    expect(themedSceneOf(sceneWith([FROST]), undefined, 'Frost').looks.working.ground).toBe(
      frostGround()
    )
  })

  it('keeps the day rotation for a name the scene does not have, or none', () => {
    const rotation = groundsOver(undefined)
    expect(rotation.size).toBeGreaterThan(1)
    expect(groundsOver('Autumn')).toEqual(rotation)
  })

  it('drops a theme that takes the reserved name plain, as Orca does', () => {
    expect(sceneWith([{ ...DUSK, name: 'Plain' }]).themes).toBeUndefined()
    expect(sceneWith([{ ...DUSK, name: { en: 'Clear', es: 'plain' } }]).themes).toBeUndefined()
  })
})

describe('the chosen theme in the game config', () => {
  it('comes from the launch env until Orca answers', () => {
    const env = gameConfigOfEnv({ ORCA_GAME_SCENE_THEME: ' Frost ' })
    expect(env.sceneTheme).toBe('Frost')
    expect(effectiveConfigOf(env, {}, undefined).sceneTheme).toBe('Frost')
  })

  it("follows Orca's answer, which clears it by leaving it out", () => {
    const env = gameConfigOfEnv({ ORCA_GAME_SCENE_THEME: 'Frost' })
    expect(
      effectiveConfigOf(env, { scene: 'quest', sceneTheme: 'Dusk' }, undefined).sceneTheme
    ).toBe('Dusk')
    expect(effectiveConfigOf(env, { scene: 'quest' }, undefined).sceneTheme).toBeUndefined()
    expect(gameConfigOfEnv({}).sceneTheme).toBeUndefined()
    expect(DEFAULT_GAME_CONFIG.sceneTheme).toBeUndefined()
  })
})

describe('the calendar day in a timezone', () => {
  it('counts days since 1970 on the zone’s own calendar', () => {
    // 2026-10-21 03:00 UTC is still 2026-10-20 in Bogota.
    const at = Date.UTC(2026, 9, 21, 3)
    expect(dayOf(at, 'UTC')).toBe(Date.UTC(2026, 9, 21) / 86_400_000)
    expect(dayOf(at, 'America/Bogota')).toBe(Date.UTC(2026, 9, 20) / 86_400_000)
  })
})

import { describe, expect, it } from 'vitest'

import type { SceneAdvisor } from '../types'

import type { HudPalette } from '../hooks/scenes/index'
import { QUEST_SCENE } from '../hooks/scenes/quest'
import { sceneDefinitionOf } from '../hooks/scenes/scene-shape'
import { ORCHESTRATOR_GAME_SCENE_TEMPLATE } from '../../../../src/shared/orchestrator-game-scene-authoring'
import { parseOrchestratorGameScene } from '../../../../src/shared/orchestrator-game-scene'

const NO_ADVISOR: SceneAdvisor = { frames: [], colors: {} }
// Quest's night sky, the hud palette the template writes.
const QUEST_HUD: HudPalette = {
  skyTop: 0x1a1f33,
  skyBottom: 0x2b3150,
  frame: 0xc9a24a,
  text: 0xf1e2b8,
  dim: 0x8a90a8,
  star: 0xf5f3c8
}

// Why: Orca's CLI ships a copy of Quest it cannot import from here; this fails when they drift.
describe('the scene template `orca game scene new` writes', () => {
  it('is the built-in Quest with its hud palette plus example extras, drawn as Orca parses it', () => {
    const parsed = parseOrchestratorGameScene(ORCHESTRATOR_GAME_SCENE_TEMPLATE, 'quest')
    const definition = parsed.ok ? parsed.definition : undefined
    // Why: the template shows its own example foe, finale, pet and theme in place of Quest's,
    // the stop gesture of Quest's advisor, and ten of Quest's roster as characters of their own.
    const { foe, finale, cast, roster, characters, themes, prop, ...quest } =
      definition ?? QUEST_SCENE
    expect([foe, finale, cast?.pet, themes].every((extra) => extra !== undefined)).toBe(true)
    // Why: a scene started from the template must not inherit Quest's sword (ORCA-1202).
    expect(prop).toBeUndefined()
    const { roster: questRoster, characters: questCharacters, ...questOwn } = QUEST_SCENE
    const {
      foe: _foe,
      finale: _finale,
      themes: _themes,
      prop: _prop,
      cast: questCast,
      ...questScene
    } = questOwn
    expect(roster).toEqual(questRoster?.slice(0, 10))
    expect(characters).toEqual(questCharacters?.slice(0, 9))
    const { gestures, ...advisor }: SceneAdvisor = cast?.advisor ?? NO_ADVISOR
    const { gestures: questGestures, ...questAdvisor }: SceneAdvisor = questCast?.advisor ?? advisor
    expect(advisor).toEqual(questAdvisor)
    expect(gestures).toEqual({ stopped: questGestures?.stopped })
    expect(quest).toEqual({ ...questScene, hud: QUEST_HUD })
    expect(sceneDefinitionOf(JSON.parse(ORCHESTRATOR_GAME_SCENE_TEMPLATE), 'quest')).toEqual(
      parsed.ok ? parsed.definition : undefined
    )
  })
})

import { describe, expect, it } from 'vitest'

import { GAME_LOCALES, localizedNameOf } from '../hooks/game-strings'
import { DEFAULT_SCENE_ID, SCENES, sceneOf, setContributedScenes } from '../hooks/scenes/index'

const QUEST = sceneOf('quest')

describe('scene registry', () => {
  it('ships quest as the default and falls back to it for an unknown id', () => {
    expect(DEFAULT_SCENE_ID).toBe('quest')
    expect(Object.keys(SCENES)).toContain('quest')
    expect(sceneOf('nope')).toBe(QUEST)
    expect(sceneOf(undefined)).toBe(QUEST)
    expect(QUEST.id).toBe('quest')
  })

  it('never mistakes an Object prototype member for a scene', () => {
    expect(sceneOf('constructor')).toBe(QUEST)
    expect(sceneOf('__proto__')).toBe(QUEST)
  })

  it('resolves a contributed scene by its id until Orca stops serving it', () => {
    const orbit = { ...QUEST, id: 'acme.space/orbit' }
    expect(setContributedScenes([orbit])).toBe(true)
    expect(sceneOf('acme.space/orbit')).toBe(orbit)
    expect(setContributedScenes([{ ...orbit }])).toBe(false)
    expect(setContributedScenes([{ ...orbit, id: 'quest' }])).toBe(true)
    expect(sceneOf('quest')).toBe(QUEST)
    expect(setContributedScenes([])).toBe(true)
    expect(sceneOf('acme.space/orbit')).toBe(QUEST)
  })

  it('every phase has its own sky, costume, card name and card color', () => {
    const phases = Object.keys(QUEST.looks).sort()
    expect(phases).toEqual(['build', 'docs', 'handoff', 'pr', 'verify', 'working'])
    expect(Object.keys(QUEST.costumes).sort()).toEqual(phases)
    expect(Object.keys(QUEST.cards).sort()).toEqual(phases)
    expect(new Set(Object.values(QUEST.looks).map((look) => look.skyTop)).size).toBe(6)
    expect(new Set(Object.values(QUEST.cards).map((card) => card.color)).size).toBe(6)
    expect(new Set(Object.values(QUEST.cards).map((card) => card.name)).size).toBe(6)
  })

  it('names every quest character in every language Orca ships', () => {
    const names = [...Object.values(QUEST.cards), QUEST.teller].map((card) => card.name)
    for (const locale of GAME_LOCALES) {
      const shown = names.map((name) => localizedNameOf(name, locale))
      expect(new Set(shown).size).toBe(7)
      expect(shown.every((one) => typeof one === 'string' && one.length > 0)).toBe(true)
    }
    expect(localizedNameOf(QUEST.cards.working.name, 'es')).toBe('Escudero')
    expect(localizedNameOf(QUEST.teller.name, 'es')).toBe('Narrador')
    expect(localizedNameOf(QUEST.cards.handoff.name, 'en')).toBe('Champion')
  })

  it('every costume fits the scene rows and names a color for each glyph', () => {
    const costumes = Object.values(QUEST.costumes)
    expect(new Set(costumes.map((costume) => costume.rows.join('|'))).size).toBe(costumes.length)
    for (const costume of costumes) {
      expect(costume.rows.every((row) => row.length === 10)).toBe(true)
      expect(costume.legs.every((row) => row.length === 10)).toBe(true)
      for (const glyph of [...costume.rows, ...costume.legs].join('').replace(/\./g, '')) {
        expect(costume.colors[glyph]).toBeDefined()
      }
    }
  })
})

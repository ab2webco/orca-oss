import { describe, expect, it } from 'vitest'
import { characterCostumeOf } from '../../../resources/claude-plugins/orca-game/hooks/character-look'
import {
  costumeSpriteOf,
  hdSpritePixel
} from '../../../resources/claude-plugins/orca-game/hooks/hd-sprite'
import type { TeamSceneBand } from '../team-drawer/team-scene-band'
import { hostPortraitOf, hostPortraitSceneOf } from './host-team-portrait'

const NOW = Date.parse('2026-12-11T12:00:00Z')

const band = (art: unknown) =>
  ({
    kind: 'stage',
    art,
    fallback: { kind: 'bundled', style: 'figures' },
    scenes: [],
    timezone: 'UTC',
    input: {},
    machines: []
  }) as unknown as TeamSceneBand

const gridOf = (portrait: ReturnType<typeof hostPortraitOf>): (string | undefined)[][] => {
  const grid = Array.from({ length: portrait.height }, () =>
    Array<string | undefined>(portrait.width).fill(undefined)
  )
  for (const run of portrait.runs) {
    for (let x = run.x; x < run.x + run.length; x++) {
      grid[run.y]![x] = run.fill
    }
  }
  return grid
}

describe('hostPortraitSceneOf', () => {
  it("takes the faces from the host's Pixel scene, and none from another style or no scene", () => {
    expect(hostPortraitSceneOf(band({ kind: 'pixel', sceneId: 'quest' }), NOW)).not.toBeNull()
    expect(hostPortraitSceneOf(band({ kind: 'bundled', style: 'figures' }), NOW)).toBeNull()
    expect(hostPortraitSceneOf({ kind: 'readable' }, NOW)).toBeNull()
    expect(hostPortraitSceneOf(null, NOW)).toBeNull()
  })
})

describe('hostPortraitOf', () => {
  const scene = hostPortraitSceneOf(band({ kind: 'pixel', sceneId: 'quest' }), NOW)!

  it("draws a member's face pixel for pixel from the desktop card's sprite", () => {
    const sprite = costumeSpriteOf(characterCostumeOf(scene, 'Juno', 'working'), 0, false)
    const expected = sprite.rows.map((_row, y) =>
      Array.from({ length: sprite.width }, (_none, x) => {
        const color = hdSpritePixel(sprite, x, y, 0, 0)
        return color === undefined ? undefined : `#${color.toString(16).padStart(6, '0')}`
      })
    )

    expect(gridOf(hostPortraitOf(scene, { role: 'member', name: 'Juno' }))).toEqual(expected)
  })

  it('crowns a lead, three pixels taller, and gives each name its own face', () => {
    const member = hostPortraitOf(scene, { role: 'member', name: 'Castillo' })
    const lead = hostPortraitOf(scene, { role: 'lead', name: 'Castillo' })

    const fills = (one: typeof lead) => new Set(one.runs.map((run) => run.fill))
    expect(lead.height).toBe(member.height + 3)
    expect([...fills(lead)].some((fill) => !fills(member).has(fill))).toBe(true)
    expect(hostPortraitOf(scene, { role: 'member', name: 'Nova' }).runs).not.toEqual(member.runs)
  })
})

// @vitest-environment happy-dom

import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import {
  characterCostumeOf,
  stewardCostumeOf
} from '../../../../../resources/claude-plugins/orca-game/hooks/character-look'
import { NOON } from '../../../../../resources/claude-plugins/orca-game/hooks/hd-daylight'
import { SCENES } from '../../../../../resources/claude-plugins/orca-game/hooks/scenes/index'
import { QUEST_SCENE } from '../../../../../resources/claude-plugins/orca-game/hooks/scenes/quest'
import type { TeamSceneActor } from '../../../../shared/team-scene/team-scene-types'
import type { TeamSceneFrame } from './team-scene-painter'
import { createPixelPainter } from './team-scene-pixel-painter'
import { gardenPaletteOf } from './team-scene-pixel-garden'
import { recordingContext } from './team-scene-recording-context'

const COLORS = { attention: '#ff0001', done: '#00ff02', working: '#0000f3', risk: '#ffaa04' }

const actor = (key: string, extra: Partial<TeamSceneActor> = {}): TeamSceneActor => ({
  key,
  role: key === 'lead' ? 'lead' : 'member',
  name: key,
  characterKey: null,
  x: key === 'lead' ? 0.84 : 0.1,
  depth: 0.5,
  facing: 1,
  pose: 'work',
  gait: 0,
  stride: 6,
  carrying: false,
  emote: null,
  jump: 0,
  ...extra
})
const frame = (actors: TeamSceneActor[], width = 360): TeamSceneFrame => ({
  width,
  height: 126,
  ratio: 1,
  t: 1,
  dt: 1 / 30,
  actors,
  effects: [],
  overflow: 0,
  stations: [],
  sites: [],
  trophies: []
})

let offscreen: ReturnType<typeof recordingContext>[] = []
beforeEach(() => {
  offscreen = []
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => {
    const r = recordingContext()
    offscreen.push(r)
    return r.g
  })
})
afterEach(() => vi.restoreAllMocks())

describe('createPixelPainter', () => {
  it('bakes the backdrop once per width and again after dispose', () => {
    const painter = createPixelPainter({ scene: QUEST_SCENE, light: NOON, colors: COLORS })
    const { g } = recordingContext()
    painter.paint(g, frame([]))
    painter.paint(g, frame([]))
    expect(offscreen).toHaveLength(1)
    painter.paint(g, frame([], 300))
    expect(offscreen).toHaveLength(2)
    painter.dispose()
    painter.paint(g, frame([], 300))
    expect(offscreen).toHaveLength(3)
  })

  // ORCA-1139: the game's clouds drift with its tick; a backdrop baked at tick 0 froze them.
  it('rebakes the sky as its clouds drift, and not on every frame', () => {
    const painter = createPixelPainter({ scene: QUEST_SCENE, light: NOON, colors: COLORS })
    const { g } = recordingContext()
    painter.paint(g, { ...frame([]), t: 0 })
    painter.paint(g, { ...frame([]), t: 0.3 })
    expect(offscreen).toHaveLength(1)
    painter.paint(g, { ...frame([]), t: 3 })
    expect(offscreen).toHaveLength(2)
  })

  it("draws each member in the scene's own figure for its name", () => {
    const colorsDrawnFor = (name: string): string => {
      offscreen = []
      const painter = createPixelPainter({ scene: QUEST_SCENE, light: NOON, colors: COLORS })
      painter.paint(recordingContext().g, frame([actor(name)]))
      // The last bitmap is the sprite; the first is the backdrop.
      return JSON.stringify(offscreen.at(-1)!.calls.map((c) => c.fillStyle))
    }
    const merlin = characterCostumeOf(QUEST_SCENE, 'Merlin', 'working')
    const gawain = characterCostumeOf(QUEST_SCENE, 'Gawain', 'working')
    expect(merlin).not.toEqual(gawain)
    expect(colorsDrawnFor('Merlin')).not.toBe(colorsDrawnFor('Gawain'))
    expect(colorsDrawnFor('Merlin')).toBe(colorsDrawnFor('Merlin'))
  })

  it("plays the scene advisor's own gesture frame and holds up its mark", () => {
    const cast = {
      advisor: {
        frames: [['aab', 'bba']],
        gestures: { escalated: ['cc', 'cc'] },
        colors: { a: 0xff0000, b: 0x00ff00, c: 0x123456 }
      }
    }
    const scene = { ...QUEST_SCENE, cast }
    const paintWith = (gesture: TeamSceneActor['gesture']) => {
      offscreen = []
      const r = recordingContext()
      createPixelPainter({ scene, light: NOON, colors: COLORS }).paint(
        r.g,
        frame([actor('advisor', { role: 'advisor', x: 0.74, gesture })])
      )
      return { r, sprite: offscreen.at(-1)! }
    }
    const widthOf = (s: ReturnType<typeof recordingContext>) =>
      Math.max(...s.calls.filter((c) => c.name === 'fillRect').map((c) => c.args[0] as number))
    // The 2-wide gesture frame, not the 3-wide standing one.
    expect(widthOf(paintWith('escalated').sprite)).toBeLessThan(widthOf(paintWith(null).sprite))
    const fills = (r: ReturnType<typeof recordingContext>) =>
      r.calls.filter((c) => c.name === 'fillRect').map((c) => c.fillStyle)
    expect(fills(paintWith('escalated').r)).toContain(COLORS.attention)
    expect(fills(paintWith(null).r)).not.toContain(COLORS.attention)
  })

  it("draws the scene's own advisor and walks its pet beside the lead", () => {
    const cast = {
      advisor: { frames: [['aab', 'bba']], colors: { a: 0xff0000, b: 0x00ff00 } },
      pet: { frames: [['pp']], happy: ['pp'], colors: { p: 0x0000ff } }
    }
    const withCast = { ...QUEST_SCENE, cast }
    const castless = { ...QUEST_SCENE, cast: undefined }
    const paintOf = (scene: typeof QUEST_SCENE, actors: TeamSceneActor[]) => {
      offscreen = []
      const r = recordingContext()
      createPixelPainter({ scene, light: NOON, colors: COLORS }).paint(r.g, frame(actors))
      return { images: r.calls.filter((c) => c.name === 'drawImage').length, bitmaps: offscreen }
    }
    const advisor = actor('advisor', { role: 'advisor', x: 0.74 })
    const fillsOf = (scene: typeof QUEST_SCENE) =>
      JSON.stringify(
        paintOf(scene, [advisor])
          .bitmaps.at(-1)!
          .calls.map((c) => c.fillStyle)
      )
    expect(fillsOf(withCast)).not.toBe(fillsOf(castless))
    // The advisor's own 3-wide frame, not a 10-wide member costume.
    const sizes = paintOf(withCast, [advisor])
      .bitmaps.at(-1)!
      .calls.filter((c) => c.name === 'fillRect')
    expect(Math.max(...sizes.map((c) => c.args[0] as number))).toBeLessThan(5)

    expect(paintOf(withCast, [actor('lead')]).images).toBe(
      paintOf(castless, [actor('lead')]).images + 1
    )
    expect(paintOf(withCast, []).images).toBe(paintOf(castless, []).images)
  })

  it.each(Object.values(SCENES))('draws the built-in $id scene with no edits', (scene) => {
    const painter = createPixelPainter({ scene, light: NOON, colors: COLORS })
    const r = recordingContext()
    painter.paint(
      r.g,
      frame([actor('lead'), actor('Merlin'), actor('advisor', { role: 'advisor' })])
    )
    // Three actors and the backdrop, and the pet when the scene has one.
    expect(r.calls.filter((c) => c.name === 'drawImage')).toHaveLength(
      4 + (scene.cast?.pet ? 1 : 0)
    )
    expect(offscreen.at(-1)!.calls.filter((c) => c.name === 'fillRect').length).toBeGreaterThan(20)
  })

  // ORCA-1242: the Orca steward is the scene's own hero with a clipboard no character wears.
  it.each(Object.values(SCENES))(
    'draws the Orca steward in the $id scene, apart from its advisor and members',
    (scene) => {
      const costume = stewardCostumeOf(scene)
      const board = costume.rows.map((row) => row.at(-1)).join('')
      expect(board).toMatch(/^\.+(.)(.)\2+$/)
      expect(costume.rows.map((row) => row.at(-2)).join('')).toBe(board)
      expect(costume.legs.every((row) => row.length === costume.rows[0]!.length)).toBe(true)
      const [clip, paper] = [board.replaceAll('.', '')[0]!, board.at(-1)!]
      expect(costume.colors[clip]).toBe(scene.looks.working.sun)
      expect(costume.colors[paper]).toBe(scene.looks.working.cloud)
      const fillsOf = (a: TeamSceneActor) => {
        offscreen = []
        createPixelPainter({ scene, light: NOON, colors: COLORS }).paint(
          recordingContext().g,
          frame([a])
        )
        return JSON.stringify(offscreen.at(-1)!.calls.map((c) => c.fillStyle))
      }
      const steward = fillsOf(actor('steward', { role: 'steward', x: 0.3 }))
      expect(steward).not.toBe(fillsOf(actor('advisor', { role: 'advisor', x: 0.3 })))
      expect(steward).not.toBe(fillsOf(actor('steward', { x: 0.3 })))
    }
  )

  it("asks for the game's thought cloud, not the glass bubble", () => {
    expect(createPixelPainter({ scene: QUEST_SCENE, light: NOON, colors: COLORS }).cloudPixel).toBe(
      3
    )
  })

  it('steps between the two leg frames while walking', () => {
    const painter = createPixelPainter({ scene: QUEST_SCENE, light: NOON, colors: COLORS })
    const spriteAt = (gait: number) => {
      const r = recordingContext()
      painter.paint(r.g, frame([actor('a', { pose: 'walk', gait })]))
      return r.calls.filter((c) => c.name === 'drawImage')[1]?.args[0]
    }
    expect(spriteAt(0)).not.toBe(spriteAt(Math.PI))
    expect(spriteAt(0)).toBe(spriteAt(0.2))
  })

  it('marks a member who needs the user in the attention colour', () => {
    const painter = createPixelPainter({ scene: QUEST_SCENE, light: NOON, colors: COLORS })
    const calm = recordingContext()
    painter.paint(calm.g, frame([actor('a')]))
    const asking = recordingContext()
    painter.paint(asking.g, frame([actor('a', { pose: 'raise', emote: 'alert' })]))
    expect(calm.calls.map((c) => c.fillStyle)).not.toContain(COLORS.attention)
    expect(asking.calls.map((c) => c.fillStyle)).toContain(COLORS.attention)
  })

  // ORCA-1097: the frame loop paints ~31 times a second, so a painter that ignores t draws one still.
  describe('idle motion as V28 draws it', () => {
    const fillsAt = (pose: TeamSceneActor['pose'], t: number): string => {
      const painter = createPixelPainter({ scene: QUEST_SCENE, light: NOON, colors: COLORS })
      const r = recordingContext()
      painter.paint(r.g, { ...frame([actor('a', { pose })]), t })
      return JSON.stringify(r.calls.filter((c) => c.name === 'fillRect'))
    }
    const over = (pose: TeamSceneActor['pose']): Set<string> =>
      new Set(Array.from({ length: 24 }, (_, i) => fillsAt(pose, i / 12)))

    it('swings a working member’s tool within each 2 s', () => {
      expect(over('work').size).toBeGreaterThan(1)
    })

    it('bobs the raised tool of a member who needs the user', () => {
      expect(over('raise').size).toBeGreaterThan(1)
    })

    it('keeps a resting member still', () => {
      expect(over('idle').size).toBe(1)
    })

    it('holds a done member’s tool on the shoulder, still', () => {
      expect(over('done').size).toBe(1)
    })

    it('draws working, resting, asking and done apart at the same moment', () => {
      const looks = new Set(
        (['work', 'idle', 'raise', 'done'] as const).map((pose) => fillsAt(pose, 0.1))
      )
      expect(looks.size).toBe(4)
    })
  })

  it('draws a card face from the same sprite, crowned for the lead, crisp and centered', () => {
    const painter = createPixelPainter({ scene: QUEST_SCENE, light: NOON, colors: COLORS })
    const face = (who: Pick<TeamSceneActor, 'role' | 'key' | 'characterKey' | 'name'>) => {
      const r = recordingContext()
      painter.portrait!(r.g, who, 38)
      expect(r.g.imageSmoothingEnabled).toBe(false)
      const drawn = r.calls.filter((c) => c.name === 'drawImage')
      expect(drawn).toHaveLength(1)
      return drawn[0]!.args as [HTMLCanvasElement, number, number, number, number]
    }
    const member = face({ role: 'member', key: 'p1', characterKey: 'merlin', name: 'Merlín' })
    const again = face({ role: 'member', key: 'p2', characterKey: 'merlin', name: 'Merlín' })
    const lead = face({ role: 'lead', key: 'lead', characterKey: null, name: 'Alfred' })
    expect(again[0]).toBe(member[0])
    expect(lead[0].height).toBeGreaterThan(member[0].height)
    // Why integer: every sprite pixel must land on whole device pixels.
    expect(Number.isInteger(member[3] / member[0].width)).toBe(true)
    expect(member[3]).toBeLessThanOrEqual(38)
  })

  it.each([20, 24])('fills a %i px face tile for every role, the steward included', (size) => {
    const painter = createPixelPainter({ scene: QUEST_SCENE, light: NOON, colors: COLORS })
    for (const role of ['member', 'lead', 'steward'] as const) {
      const r = recordingContext()
      painter.portrait!(r.g, { role, key: role, characterKey: null, name: role }, size)
      const [, x, , width] = r.calls.find((c) => c.name === 'drawImage')!.args as number[]
      expect(width, role).toBeGreaterThanOrEqual(size * 0.9)
      expect(x + width, role).toBeLessThanOrEqual(size + 0.5)
    }
  })

  it.each([20, 24])(
    'at a 2x screen draws every %i px face with even columns, whole and inside its tile',
    (size) => {
      const painter = createPixelPainter({ scene: QUEST_SCENE, light: NOON, colors: COLORS })
      for (const role of ['member', 'lead', 'steward'] as const) {
        const r = recordingContext()
        Object.assign(r.g, { getTransform: () => ({ a: 2 }) })
        painter.portrait!(r.g, { role, key: role, characterKey: null, name: role }, size)
        const [image, x, y, width, height] = r.calls.find((c) => c.name === 'drawImage')!.args as [
          HTMLCanvasElement,
          number,
          number,
          number,
          number
        ]
        const column = (width / image.width) * 2
        expect(Number.isInteger(column), `${role} ${column}`).toBe(true)
        expect(column, role).toBeGreaterThanOrEqual(2)
        expect(Number.isInteger(x * 2) && Number.isInteger(y * 2), role).toBe(true)
        expect(x, role).toBeGreaterThanOrEqual(0)
        expect(x + width, role).toBeLessThanOrEqual(size)
        expect(y + height, role).toBeLessThanOrEqual(size)
        expect(width, role).toBeGreaterThanOrEqual(size * 0.75)
      }
    }
  )

  const hexOf = (n: number): string => `#${n.toString(16).padStart(6, '0')}`
  const look = QUEST_SCENE.looks.working
  const site = (stage: 0 | 1 | 2 | 3 | 4, broken = false) => ({
    key: 'm',
    spot: { x: 0.155, depth: 0.5 },
    stage,
    broken
  })

  it("grows each seat's garden in the scene's own leaf and fruit colours", () => {
    const painter = createPixelPainter({ scene: QUEST_SCENE, light: NOON, colors: COLORS })
    const rectColors = (f: TeamSceneFrame) => {
      const r = recordingContext()
      painter.paint(r.g, f)
      return r.calls.filter((c) => c.name === 'fillRect').map((c) => c.fillStyle)
    }
    const sprouting = rectColors({ ...frame([]), sites: [site(2)] })
    expect(sprouting).toContain(gardenPaletteOf(look.plant, look.sun).leaf)
    expect(sprouting).not.toContain(hexOf(look.sun))
    expect(rectColors({ ...frame([]), sites: [site(4)] })).toContain(hexOf(look.sun))
    expect(rectColors(frame([]))).not.toContain(gardenPaletteOf(look.plant, look.sun).leaf)
  })

  it('keeps a harvest crate for each trophy', () => {
    const painter = createPixelPainter({ scene: QUEST_SCENE, light: NOON, colors: COLORS })
    const r = recordingContext()
    painter.paint(r.g, { ...frame([]), trophies: [{ key: 'x', name: 'x' }] })
    expect(r.calls.some((c) => c.name === 'fillRect' && c.fillStyle === hexOf(look.sun))).toBe(true)
  })
})

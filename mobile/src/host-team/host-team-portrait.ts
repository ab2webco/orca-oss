import { characterCostumeOf } from '../../../resources/claude-plugins/orca-game/hooks/character-look'
import { crownAtOf, crownPixel } from '../../../resources/claude-plugins/orca-game/hooks/hd-crown'
import { dayOf } from '../../../resources/claude-plugins/orca-game/hooks/hd-daylight'
import {
  costumeSpriteOf,
  hdSpritePixel
} from '../../../resources/claude-plugins/orca-game/hooks/hd-sprite'
import type { SceneDefinition } from '../../../resources/claude-plugins/orca-game/hooks/scenes/scene-definition'
import { teamScenePixelSceneOf } from '../../../src/renderer/src/components/team-scene/team-scene-pixel-scene'
import type { TeamSceneBand } from '../team-drawer/team-scene-band'

/** A sprite as same-colored runs per row, so a face draws with a few rects instead of one per pixel. */
export type HostPortrait = {
  width: number
  height: number
  runs: { x: number; y: number; length: number; fill: string }[]
}

const CROWN_LIFT = 3
const scenes = new Map<string, SceneDefinition>()
const portraits = new WeakMap<SceneDefinition, Map<string, HostPortrait>>()

/** The scene the desktop's Pixel panel draws faces from; null when the host's panel draws another style. */
export function hostPortraitSceneOf(
  band: TeamSceneBand | null | undefined,
  nowMs: number
): SceneDefinition | null {
  if (band?.kind !== 'stage' || band.art.kind !== 'pixel') {
    return null
  }
  const { sceneId } = band.art
  // Why one per day: the theme of the day changes the costumes, and the same object keeps the faces cached.
  const key = `${sceneId}|${band.theme ?? ''}|${band.timezone}|${dayOf(nowMs, band.timezone)}`
  const kept = scenes.get(key)
  if (kept) {
    return kept
  }
  const scene = teamScenePixelSceneOf({
    sceneId,
    extensions: { scenes: band.scenes },
    nowMs,
    timezone: band.timezone,
    theme: band.theme
  })
  scenes.set(key, scene)
  return scene
}

const hex = (color: number): string => `#${color.toString(16).padStart(6, '0')}`

/** The face the desktop card shows: the character's standing sprite, crowned for a lead. */
export function hostPortraitOf(
  scene: SceneDefinition,
  who: { role: 'lead' | 'member'; name: string }
): HostPortrait {
  const own = portraits.get(scene) ?? new Map<string, HostPortrait>()
  portraits.set(scene, own)
  const key = `${who.role}:${who.name}`
  const kept = own.get(key)
  if (kept) {
    return kept
  }
  const sprite = costumeSpriteOf(characterCostumeOf(scene, who.name, 'working'), 0, false)
  const lift = who.role === 'lead' ? CROWN_LIFT : 0
  const crown = crownAtOf(sprite.rows, 0, lift)
  const height = sprite.rows.length + lift
  const colorAt = (x: number, y: number): number | undefined =>
    (lift ? crownPixel(x, y, crown.left, crown.top) : undefined) ??
    hdSpritePixel(sprite, x, y, 0, lift)
  const runs: HostPortrait['runs'] = []
  for (let y = 0; y < height; y++) {
    let x = 0
    while (x < sprite.width) {
      const color = colorAt(x, y)
      let end = x + 1
      while (end < sprite.width && colorAt(end, y) === color) {
        end++
      }
      if (color !== undefined) {
        runs.push({ x, y, length: end - x, fill: hex(color) })
      }
      x = end
    }
  }
  const portrait = { width: sprite.width, height, runs }
  own.set(key, portrait)
  return portrait
}

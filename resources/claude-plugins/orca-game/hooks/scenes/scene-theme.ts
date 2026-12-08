import type { LocalizedName } from '../../types'
import { mix } from '../pixel-canvas'
import type { Look, LookColor, SceneDefinition, ScenePhase, SceneTheme } from './scene-definition'

// A scene's palette themes take turns by calendar day with its plain looks, unless the project
// names one in `orchestratorGame.sceneTheme`.

/** The reserved choice that pins the scene's plain looks, the rotation's own themeless day. */
export const PLAIN_SCENE_THEME = 'plain'

// Why offset by the id: two themed scenes should not change on the same days.
const offsetOf = (id: string): number =>
  [...id].reduce((sum, one) => (Math.imul(sum, 31) + (one.codePointAt(0) ?? 0)) | 0, 7) >>> 0

/** The theme a scene wears on `day` (days since 1970), or none on its plain days. */
export const themeOfDay = (scene: SceneDefinition, day: number): SceneTheme | undefined => {
  const themes = scene.themes ?? []
  const slot = (day + offsetOf(scene.id)) % (themes.length + 1)
  return slot === 0 ? undefined : themes[slot - 1]
}

const namesOf = (name: LocalizedName): string[] =>
  typeof name === 'string' ? [name] : Object.values(name).filter((one) => one !== undefined)

const sameName = (a: string, b: string): boolean =>
  a.trim().toLocaleLowerCase('en-US') === b.trim().toLocaleLowerCase('en-US')

/** Whether a theme takes the reserved name in any language; such a theme is dropped like a bad one. */
export const isPlainThemeName = (name: LocalizedName): boolean =>
  namesOf(name).some((one) => sameName(one, PLAIN_SCENE_THEME))

/** The scene's theme called `name` in any of its languages, ignoring case. */
export const themeNamed = (scene: SceneDefinition, name: string): SceneTheme | undefined =>
  scene.themes?.find((theme) => namesOf(theme.name).some((one) => sameName(one, name)))

/** Whether `choice` pins the scene's look: `plain`, or one of its themes; anything else rotates. */
export const isSceneThemeChosen = (scene: SceneDefinition, choice: string | undefined): boolean =>
  choice !== undefined &&
  (sameName(choice, PLAIN_SCENE_THEME) || themeNamed(scene, choice) !== undefined)

const themedLookOf = (look: Look, theme: SceneTheme): Look => ({
  ...look,
  ...Object.fromEntries(
    (Object.entries(theme.look) as [LookColor, number | undefined][]).flatMap(([key, color]) =>
      color === undefined ? [] : [[key, mix(look[key], color, theme.weight)]]
    )
  )
})

const themed = new WeakMap<SceneDefinition, { theme: SceneTheme; scene: SceneDefinition }>()

const themeOf = (
  scene: SceneDefinition,
  day: number | undefined,
  choice: string | undefined
): SceneTheme | undefined => {
  if (choice !== undefined && sameName(choice, PLAIN_SCENE_THEME)) {
    return undefined
  }
  const named = choice === undefined ? undefined : themeNamed(scene, choice)
  if (named !== undefined) {
    return named
  }
  return day === undefined ? undefined : themeOfDay(scene, day)
}

/**
 * The scene in the project's chosen theme, else its theme of `day`; the same scene when that is
 * the plain look or the day is unknown.
 */
export const themedSceneOf = (
  scene: SceneDefinition,
  day: number | undefined,
  choice?: string
): SceneDefinition => {
  const theme = themeOf(scene, day, choice)
  if (theme === undefined) {
    return scene
  }
  const kept = themed.get(scene)
  if (kept?.theme === theme) {
    return kept.scene
  }
  const looks = Object.fromEntries(
    Object.entries(scene.looks).map(([phase, look]) => [phase, themedLookOf(look, theme)])
  ) as Record<ScenePhase, Look>
  const next = { ...scene, looks }
  themed.set(scene, { theme, scene: next })
  return next
}

import type { OrchestratorGameSceneExtension } from './orchestrator-game-scene'

const SCENE_THEME_MAX_LENGTH = 64

const SCENE_THEME_TEXT_WARNING = `orchestratorGame.sceneTheme must be a theme name or plain, at most ${SCENE_THEME_MAX_LENGTH} characters`

const SCENE_THEME_PROJECT_ONLY_WARNING =
  'orchestratorGame.sceneTheme is read only from orca.yaml or the project Settings'

/** A stored theme choice, trimmed; null when it is not one. */
export function sceneThemeOf(value: unknown): string | null {
  const text = typeof value === 'string' ? value.trim() : ''
  return text === '' || text.length > SCENE_THEME_MAX_LENGTH ? null : text
}

/** orca.yaml's or Settings' `sceneTheme`, as the layer parser reads each key. */
export function parseGameSceneTheme(raw: unknown): {
  value: string | undefined
  warnings: string[]
} {
  const theme = sceneThemeOf(raw)
  return theme === null
    ? { value: undefined, warnings: [SCENE_THEME_TEXT_WARNING] }
    : { value: theme, warnings: [] }
}

/**
 * One layer's choice over `below`, the choice of the layers under it; a bad or global value keeps
 * `below` and says why in `warnings`.
 */
export function layerSceneThemeOf(
  source: 'global' | 'project' | 'local',
  raw: unknown,
  below: string | null,
  warnings: string[]
): string | null {
  if (raw === undefined) {
    return below
  }
  // Why: a theme name belongs to one scene, and a global one would follow every repo's scene.
  const theme = source === 'global' ? null : sceneThemeOf(raw)
  if (theme === null) {
    warnings.push(source === 'global' ? SCENE_THEME_PROJECT_ONLY_WARNING : SCENE_THEME_TEXT_WARNING)
  }
  return theme ?? below
}

// Why a copy of the mod's data: main does not bundle the mod's scenes; a test keeps the two equal.
/** Each built-in scene's theme names in every language, as the mod's scene files list them. */
export const ORCHESTRATOR_GAME_BUILT_IN_SCENE_THEMES: Readonly<Record<string, readonly string[]>> =
  {
    quest: ['Autumn', 'Otoño', 'Frost', 'Escarcha'],
    vigilante: ['Neon', 'Neón', 'Fog', 'Niebla'],
    jrpg: ['Ember', 'Brasa', 'Moonlit', 'Lunar'],
    tamer: ['Spring', 'Primavera', 'Dusk', 'Ocaso']
  }

const sameThemeName = (a: string, b: string): boolean =>
  a.trim().toLocaleLowerCase('en-US') === b.trim().toLocaleLowerCase('en-US')

/**
 * A warning when `choice` names no theme of the scene Pixel draws, which then keeps the day
 * rotation; resolved as the mod does: a built-in by id, else a carried scene, else Quest.
 */
export function sceneThemeWarningsOf(
  choice: string | null,
  sceneId: string,
  scenes: readonly OrchestratorGameSceneExtension[]
): string[] {
  if (choice === null || sameThemeName(choice, 'plain')) {
    return []
  }
  const builtIn = Object.hasOwn(ORCHESTRATOR_GAME_BUILT_IN_SCENE_THEMES, sceneId)
  const carried = builtIn ? undefined : scenes.find((one) => one.id === sceneId)?.definition
  const drawn = builtIn ? sceneId : carried ? sceneId : 'quest'
  const names =
    carried === undefined
      ? ORCHESTRATOR_GAME_BUILT_IN_SCENE_THEMES[drawn]!
      : (carried.themes ?? []).flatMap((theme) =>
          typeof theme.name === 'string'
            ? [theme.name]
            : Object.values(theme.name).filter((one): one is string => one !== undefined)
        )
  if (names.some((one) => sameThemeName(one, choice))) {
    return []
  }
  const known = names.length === 0 ? 'it has none' : `it has ${names.join(', ')}`
  return [
    `orchestratorGame.sceneTheme ${choice} is not a theme of scene ${drawn} (${known}); drawing the theme of the day`
  ]
}

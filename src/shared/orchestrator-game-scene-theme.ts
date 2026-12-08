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

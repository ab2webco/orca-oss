import { z } from 'zod'
import {
  orchestratorGameSceneCastOf,
  type OrchestratorGameSceneCast
} from './orchestrator-game-scene-cast'
import {
  byPhase,
  color,
  costumeSchema,
  displayText,
  hexColor,
  localizedSceneName
} from './orchestrator-game-scene-values'
import type { GameMemberName } from './orchestrator-game-member-names'
import {
  sceneRosterOf,
  type OrchestratorGameSceneCharacter
} from './orchestrator-game-scene-characters'
import {
  orchestratorGameScene3dOf,
  type OrchestratorGameScene3d
} from './orchestrator-game-scene-3d'
import {
  orchestratorGameSceneNativeOf,
  type OrchestratorGameSceneNative
} from './orchestrator-game-scene-native'
import {
  orchestratorGameScenePropOf,
  type OrchestratorGameSceneProp
} from './orchestrator-game-scene-prop'

/** Scenes a plugin contributes to the Agent Teams game: inert JSON the bundled mod draws. */

export const ORCHESTRATOR_GAME_SCENE_PHASES = [
  'working',
  'docs',
  'build',
  'verify',
  'pr',
  'handoff'
] as const

export const ORCHESTRATOR_GAME_SCENE_MAX_BYTES = 64 * 1024

const lookSchema = z.object({
  skyTop: color,
  skyBottom: color,
  sun: color,
  isNight: z.boolean(),
  far: color,
  snow: color,
  near: color,
  ground: color,
  plant: color,
  plantKind: z.enum(['tree', 'cactus', 'none', 'antenna', 'crystal', 'flower']),
  cloud: color,
  scenery: z.enum(['peaks', 'skyline', 'crystals', 'meadow']).optional(),
  isSignal: z.boolean().optional()
})

const cardSchema = z.object({ icon: displayText(4), name: localizedSceneName, color: hexColor })

// Mirrors the mod's isRasterText: Latin, punctuation, box drawing and blocks, ★ and card suits.
const isPixelArtCode = (code: number): boolean =>
  (code >= 0x20 && code < 0x7f) ||
  (code >= 0xa0 && code < 0x300) ||
  (code >= 0x2010 && code <= 0x2027) ||
  (code >= 0x2500 && code <= 0x25ff) ||
  code === 0x2605 ||
  (code >= 0x2660 && code <= 0x2667)
// Why: older scene files carry a finale the pixel art once painted; it keeps its narrow-glyph rule so they still load.
const pixelArtText = z
  .string()
  .min(1)
  .max(24)
  .refine(
    (value) => [...value].every((one) => isPixelArtCode(one.codePointAt(0) ?? 0)),
    'must be width-1 characters (Latin, punctuation, box drawing, ★ or card suits)'
  )
const finaleSchema = z.union([
  pixelArtText,
  z.object({
    en: pixelArtText,
    es: pixelArtText.optional()
  })
])

// Why not strict: a scene written for a newer Orca keeps working on an older one.
const sceneFileSchema = z.object({
  looks: byPhase(lookSchema),
  costumes: byPhase(costumeSchema),
  cards: byPhase(cardSchema),
  teller: cardSchema,
  band: z.object({ gold: hexColor, ink: hexColor, panel: hexColor, parchment: hexColor }),
  foe: costumeSchema.optional(),
  finale: finaleSchema.optional(),
  hud: z
    .object({
      skyTop: color,
      skyBottom: color,
      frame: color,
      text: color,
      dim: color,
      star: color
    })
    .optional()
})

const THEMES_MAX = 8
const themesError = `must be a list of 1 to ${THEMES_MAX} themes`
const weightError = 'must be from 0 to 1'

/** The theme choice that pins a scene's plain look, so no theme may take its name. */
export const ORCHESTRATOR_GAME_PLAIN_SCENE_THEME = 'plain'

const PLAIN_THEME_NAME_ERROR = `"${ORCHESTRATOR_GAME_PLAIN_SCENE_THEME}" is reserved for the scene's plain look`

const isPlainName = (name: string): boolean =>
  name.trim().toLowerCase() === ORCHESTRATOR_GAME_PLAIN_SCENE_THEME

const namesOfTheme = (name: z.infer<typeof localizedSceneName>): string[] =>
  (typeof name === 'string' ? [name] : Object.values(name)).filter(
    (one): one is string => one !== undefined
  )

const themeName = localizedSceneName.refine(
  (name) => !namesOfTheme(name).some(isPlainName),
  PLAIN_THEME_NAME_ERROR
)

const themeSchema = z.object({
  name: themeName,
  weight: z.number({ error: weightError }).min(0, weightError).max(1, weightError),
  look: lookSchema
    .pick({
      skyTop: true,
      skyBottom: true,
      sun: true,
      far: true,
      snow: true,
      near: true,
      ground: true,
      plant: true,
      cloud: true
    })
    .partial()
    .refine(
      (look) => Object.values(look).some((one) => one !== undefined),
      'must set at least one look color'
    )
})
const themesSchema = z
  .array(themeSchema, { error: themesError })
  .min(1, themesError)
  .max(THEMES_MAX, themesError)

export type OrchestratorGameSceneTheme = z.infer<typeof themeSchema>

export type OrchestratorGameSceneDefinition = z.infer<typeof sceneFileSchema> & {
  id: string
  cast?: OrchestratorGameSceneCast
  prop?: OrchestratorGameSceneProp
  /** Names a lead's members take, in order. */
  roster?: GameMemberName[]
  /** The roster entries that bring a look of their own; the rest wear the phase costumes. */
  characters?: OrchestratorGameSceneCharacter[]
  /** Palette variants the band shows one a day, in turn with the plain looks. */
  themes?: OrchestratorGameSceneTheme[]
  /** What the WebGL panel draws; without it the scene is 2D only. */
  scene3d?: OrchestratorGameScene3d
  /** Image art for the native panel's styles; without it the scene draws in Pixel. */
  native?: OrchestratorGameSceneNative
}

type SceneParse =
  | { ok: true; definition: OrchestratorGameSceneDefinition; warnings: string[] }
  | { ok: false; error: string }

const rawCastOf = (raw: unknown): unknown =>
  typeof raw === 'object' && raw !== null && 'cast' in raw ? raw.cast : undefined

// Why apart, like the cast: a bad roster only costs the names, never the scene.
function rosterOf(
  raw: unknown,
  costumes: Record<string, { colors: Record<string, number> }> | undefined
): ReturnType<typeof sceneRosterOf> {
  if (typeof raw !== 'object' || raw === null || !('roster' in raw)) {
    return { issues: [] }
  }
  // Why only with costumes: a palette glyph is checked against them, and a broken scene has none.
  const glyphs =
    costumes === undefined
      ? undefined
      : new Set(Object.values(costumes).flatMap((one) => Object.keys(one.colors)))
  return sceneRosterOf(raw.roster, glyphs)
}

// Why apart, like the roster: bad themes only cost the variants, never the scene.
function themesOf(raw: unknown): { themes?: OrchestratorGameSceneTheme[]; issues: string[] } {
  if (typeof raw !== 'object' || raw === null || !('themes' in raw)) {
    return { issues: [] }
  }
  const parsed = themesSchema.safeParse(raw.themes)
  return parsed.success
    ? { themes: parsed.data, issues: [] }
    : {
        issues: parsed.error.issues.map(
          (issue) => `${['themes', ...issue.path].join('.')}: ${issue.message}`
        )
      }
}

export type OrchestratorGameSceneExtension = {
  id: string
  pluginId: string
  definition: OrchestratorGameSceneDefinition
}

export type OrchestratorGameSceneSource = { pluginId: string; id: string } & (
  | { text: string }
  | { error: string }
)

/** Every reason Orca would refuse `text` as a scene, each as `path: message`; empty when valid. */
export function orchestratorGameSceneIssues(text: string): string[] {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return ['not valid JSON']
  }
  const parsed = sceneFileSchema.safeParse(raw)
  return [
    ...(parsed.success
      ? []
      : parsed.error.issues.map(
          (issue) => `${issue.path.join('.') || '(root)'}: ${issue.message}`
        )),
    ...orchestratorGameSceneCastOf(rawCastOf(raw)).issues,
    ...orchestratorGameScenePropOf(raw).issues,
    ...rosterOf(raw, parsed.success ? parsed.data.costumes : undefined).issues,
    ...themesOf(raw).issues,
    ...orchestratorGameScene3dOf(raw).issues,
    ...orchestratorGameSceneNativeOf(raw).issues
  ]
}

export function parseOrchestratorGameScene(text: string, id: string): SceneParse {
  let raw: unknown
  try {
    raw = JSON.parse(text)
  } catch {
    return { ok: false, error: 'not valid JSON' }
  }
  const parsed = sceneFileSchema.safeParse(raw)
  if (!parsed.success) {
    const issue = parsed.error.issues[0]
    return {
      ok: false,
      error: `${issue?.path.join('.') || '(root)'}: ${issue?.message ?? 'invalid scene'}`
    }
  }
  // Why apart: a bad pet or advisor is left out with a warning; the scene and its hero still draw.
  const { cast, issues } = orchestratorGameSceneCastOf(rawCastOf(raw))
  const { prop, issues: propIssues } = orchestratorGameScenePropOf(raw)
  const { roster, characters, issues: rosterIssues } = rosterOf(raw, parsed.data.costumes)
  const { themes, issues: themeIssues } = themesOf(raw)
  const { scene3d, issues: scene3dIssues } = orchestratorGameScene3dOf(raw)
  const { native, issues: nativeIssues } = orchestratorGameSceneNativeOf(raw)
  return {
    ok: true,
    definition: {
      ...parsed.data,
      ...(cast === undefined ? {} : { cast }),
      ...(prop === undefined ? {} : { prop }),
      ...(roster === undefined ? {} : { roster }),
      ...(characters === undefined ? {} : { characters }),
      ...(themes === undefined ? {} : { themes }),
      ...(scene3d === undefined ? {} : { scene3d }),
      ...(native === undefined ? {} : { native }),
      id
    },
    warnings: [
      ...issues,
      ...propIssues,
      ...rosterIssues,
      ...themeIssues,
      ...scene3dIssues,
      ...nativeIssues
    ]
  }
}

// Why `<pluginId>/<id>`: two plugins, or a plugin and the built-in quest, can never share an id.
export const orchestratorGameSceneId = (pluginId: string, id: string): string => `${pluginId}/${id}`

export function orchestratorGameScenesOf(sources: readonly OrchestratorGameSceneSource[]): {
  scenes: OrchestratorGameSceneExtension[]
  warnings: string[]
} {
  const scenes: OrchestratorGameSceneExtension[] = []
  const warnings: string[] = []
  const seen = new Set<string>()
  for (const source of sources) {
    const id = orchestratorGameSceneId(source.pluginId, source.id)
    const parsed: SceneParse = seen.has(id)
      ? { ok: false, error: 'duplicate scene id' }
      : 'error' in source
        ? { ok: false, error: source.error }
        : parseOrchestratorGameScene(source.text, id)
    if (!parsed.ok) {
      warnings.push(`game scene ${id} dropped: ${parsed.error}`)
      continue
    }
    seen.add(id)
    warnings.push(...parsed.warnings.map((one) => `game scene ${id}: ${one}; drawn without it`))
    scenes.push({ id, pluginId: source.pluginId, definition: parsed.definition })
  }
  return { scenes, warnings }
}

import { parseGameActions, type OrchestratorGameAction } from './orchestrator-game-actions'
import type { GameStewardConfig } from './orchestrator-game-steward-config'
import {
  gameMachineActionsOf,
  parseGameMachineActions,
  withGameMachineActions,
  type GameMachineAction
} from './orchestrator-game-machine-actions'
import {
  mergeGameOrcaActions,
  parseGameOrcaActions,
  type OrchestratorGameOrcaActions
} from './orchestrator-game-orca-actions'
import {
  resolveGameLead,
  type GameHostProfile,
  type OrchestratorGameLeadLayer
} from './orchestrator-game-lead'
import {
  parseGameActivityRules,
  parseGameLinkTemplates,
  type OrchestratorGameActivityRule,
  type OrchestratorGameLinkTemplate
} from './orchestrator-game-integrations'
import {
  parseGameReviewsSource,
  parseGameTodoSource,
  type OrchestratorGameReviewsSource,
  type OrchestratorGameTodoSource
} from './orchestrator-game-project-work'
import {
  resolveGameRewardWeights,
  type GameRewardWeights
} from './orchestrator-game-reward-weights'
import {
  isLookKey,
  lookFieldOf,
  ORCHESTRATOR_GAME_LOCAL_TIMEZONE,
  type OrchestratorGameRender
} from './orchestrator-game-render'
import type { OrchestratorGamePanelLayer } from './orchestrator-game-panel'
import { ORCHESTRATOR_GAME_SECTION_PARSERS } from './orchestrator-game-layer-sections'
import { layerSceneThemeOf } from './orchestrator-game-scene-theme'
import {
  orchestratorGameSceneFileErrorText,
  orchestratorGameSceneFileId,
  parseOrchestratorGameSceneFile
} from './orchestrator-game-scene-file'

export type OrchestratorGameMode = 'on' | 'zen' | 'flat' | 'off'

// Why flat last but off: a mod older than flat reads it as unknown and keeps its launch mode.
export const ORCHESTRATOR_GAME_MODES: readonly OrchestratorGameMode[] = ['on', 'zen', 'flat', 'off']

/** Where the game's links open: Orca's own browser, or the system's where the person is signed in. */
export type OrchestratorGameOpenLinks = 'orca' | 'system'

export const ORCHESTRATOR_GAME_OPEN_LINKS: readonly OrchestratorGameOpenLinks[] = ['orca', 'system']

export type OrchestratorGameConfig = {
  mode: OrchestratorGameMode
  /** Show the game: false hides it and keeps `mode` as the default view for when it returns. */
  show: boolean
  scene: string
  /** The pixel band in Agent Teams panes; off draws no pixels there and keeps the game itself. */
  band: boolean
  hud: boolean
  rewards: boolean
  tracker: boolean
  openLinks: OrchestratorGameOpenLinks
  render: OrchestratorGameRender
  /** An IANA zone for the hd scene's day and night, or `local` for the machine's clock. */
  timezone: string
}

/** Lists that a later layer replaces whole; kept out of the config so Settings and the env stay scalar. */
export type OrchestratorGameIntegrations = {
  links: OrchestratorGameLinkTemplate[]
  activity: OrchestratorGameActivityRule[]
  /** Project buttons that send the lead a prompt or run an MCP tool. */
  actions: OrchestratorGameAction[]
  /** Changes to Orca's own lead buttons; merged field by field across layers. */
  orcaActions: OrchestratorGameOrcaActions
  /** Where the band's To Do comes from; null picks it from the repo and its linked work item. */
  todo: OrchestratorGameTodoSource | null
  /** What the PR list's link does; a later layer replaces it whole. */
  reviews: OrchestratorGameReviewsSource
}

export type OrchestratorGameLayer = Partial<OrchestratorGameConfig> &
  Partial<Omit<OrchestratorGameIntegrations, 'todo' | 'reviews'>> & {
    reviews?: OrchestratorGameReviewsSource
    todo?: OrchestratorGameTodoSource
    /** How the lead orchestrates; merged key by key across layers. */
    orchestrator?: OrchestratorGameLeadLayer
    /** XP per reward; merged key by key across layers, 0 turns one off. */
    rewardWeights?: Partial<GameRewardWeights>
    /** A scene JSON relative to the worktree root; read only from the project layers. */
    sceneFile?: string
    /** The scene's theme to wear every day, by name or `plain`; read only from the project layers. */
    sceneTheme?: string
    /** The native panel's look and tabs; merged key by key across layers. */
    panel?: OrchestratorGamePanelLayer
    /** Settings' per-action changes over orca.yaml's actions, keyed by command; read only from the
     *  local layer, so old hosts keep the whole-list `actions` override. */
    machineActions?: GameMachineAction[]
    /** The Orca steward's high-risk paths (ORCA-1242); read only from orca.yaml. */
    steward?: GameStewardConfig
    secondReview?: boolean
  }

export type OrchestratorGameSource = 'default' | 'global' | 'project' | 'local'

export type ResolvedOrchestratorGameConfig = {
  config: OrchestratorGameConfig
  sources: Record<keyof OrchestratorGameConfig, OrchestratorGameSource>
  /** The worktree path the effective scene is read from, when a scene file won over `scene`. */
  sceneFile: string | null
  /** The project's pinned theme name or `plain`; null keeps the day rotation. */
  sceneTheme: string | null
  warnings: string[]
}

// Why listed here: the bundled mod ships these art sets, so Settings offers them without a plugin.
export const ORCHESTRATOR_GAME_BUILT_IN_SCENES = ['quest', 'vigilante', 'jrpg', 'tamer'] as const

export type OrchestratorGameBuiltInScene = (typeof ORCHESTRATOR_GAME_BUILT_IN_SCENES)[number]

export const DEFAULT_ORCHESTRATOR_GAME_CONFIG: OrchestratorGameConfig = {
  mode: 'on',
  show: true,
  scene: 'quest',
  band: false,
  hud: true,
  rewards: true,
  tracker: true,
  openLinks: 'orca',
  render: 'classic',
  timezone: ORCHESTRATOR_GAME_LOCAL_TIMEZONE
}

const KEYS = Object.keys(DEFAULT_ORCHESTRATOR_GAME_CONFIG) as (keyof OrchestratorGameConfig)[]

// Why: later layers win — the repo owner's orca.yaml over global Settings, the dev's local override over both.
export const ORCHESTRATOR_GAME_LAYER_ORDER: readonly Exclude<OrchestratorGameSource, 'default'>[] =
  ['global', 'project', 'local']

export function resolveOrchestratorGameConfig(
  layers: Partial<Record<Exclude<OrchestratorGameSource, 'default'>, OrchestratorGameLayer>>
): ResolvedOrchestratorGameConfig {
  const config = { ...DEFAULT_ORCHESTRATOR_GAME_CONFIG }
  const sources = Object.fromEntries(KEYS.map((key) => [key, 'default'])) as Record<
    keyof OrchestratorGameConfig,
    OrchestratorGameSource
  >
  let sceneFile: string | null = null
  let sceneTheme: string | null = null
  const warnings: string[] = []
  for (const source of ORCHESTRATOR_GAME_LAYER_ORDER) {
    const layer = layers[source]
    if (!layer) {
      continue
    }
    sceneTheme = layerSceneThemeOf(source, layer.sceneTheme, sceneTheme, warnings)
    for (const key of KEYS) {
      if (layer[key] === undefined) {
        continue
      }
      // Why: a hand-edited Settings value is not parsed on the way in, so it is checked here.
      const checked = isLookKey(key)
        ? lookFieldOf(key, layer[key])
        : { value: layer[key], warning: undefined }
      if (checked.warning !== undefined) {
        warnings.push(checked.warning)
        continue
      }
      Object.assign(config, { [key]: checked.value })
      sources[key] = source
    }
    if (layer.scene !== undefined) {
      sceneFile = null
    }
    if (layer.sceneFile === undefined) {
      continue
    }
    // Why: a path means a worktree, which only a project has; a global one would follow every repo.
    if (source === 'global') {
      warnings.push(
        'orchestratorGame.sceneFile is read only from orca.yaml or the project Settings'
      )
      continue
    }
    const parsed = parseOrchestratorGameSceneFile(layer.sceneFile)
    if (!parsed.ok) {
      warnings.push(
        `orchestratorGame.sceneFile ${orchestratorGameSceneFileErrorText(parsed.error)}`
      )
      continue
    }
    sceneFile = parsed.path
    config.scene = orchestratorGameSceneFileId(parsed.path)
    sources.scene = source
  }
  return { config, sources, sceneFile, sceneTheme, warnings }
}

// Why: Settings layers are plain JSON a user can hand-edit, so every layer is re-validated, not only orca.yaml.
export function resolveOrchestratorGameIntegrations(
  layers: Partial<Record<Exclude<OrchestratorGameSource, 'default'>, OrchestratorGameLayer>>
): OrchestratorGameIntegrations {
  const resolved: OrchestratorGameIntegrations = {
    links: [],
    activity: [],
    actions: [],
    orcaActions: {},
    todo: null,
    reviews: {}
  }
  for (const source of ORCHESTRATOR_GAME_LAYER_ORDER) {
    const layer = layers[source]
    if (layer?.links !== undefined) {
      resolved.links = parseGameLinkTemplates(layer.links).value ?? []
    }
    if (layer?.activity !== undefined) {
      resolved.activity = parseGameActivityRules(layer.activity).value ?? []
    }
    if (layer?.actions !== undefined) {
      resolved.actions = parseGameActions(layer.actions).value ?? []
    }
    if (layer?.reviews !== undefined) {
      resolved.reviews = parseGameReviewsSource(layer.reviews).value ?? {}
    }
    const todo = layer?.todo === undefined ? undefined : parseGameTodoSource(layer.todo).value
    if (todo !== undefined) {
      resolved.todo = todo
    }
  }
  const machine = parseGameMachineActions(layers.local?.machineActions).value
  if (machine !== undefined) {
    resolved.actions = withGameMachineActions(resolved.actions, machine)
  } else if (layers.local?.actions !== undefined) {
    // Why: an old whole-list copy reads as the changes it made, as Settings shows it, so orca.yaml
    // keeps what it left unset; only a list whose every action has a command can be matched.
    const project = parseGameActions(layers.project?.actions ?? layers.global?.actions).value ?? []
    if (project.every((action) => action.command !== undefined)) {
      const old = parseGameActions(layers.local.actions).value ?? []
      resolved.actions = withGameMachineActions(project, gameMachineActionsOf(project, old))
    }
  }
  resolved.orcaActions = mergeGameOrcaActions(
    ORCHESTRATOR_GAME_LAYER_ORDER.map(
      (source) => parseGameOrcaActions(layers[source]?.orcaActions).value
    )
  )
  return resolved
}

export function resolveOrchestratorGameLead(
  layers: Partial<Record<Exclude<OrchestratorGameSource, 'default'>, OrchestratorGameLayer>>,
  host: GameHostProfile | null = null
) {
  return resolveGameLead(
    ORCHESTRATOR_GAME_LAYER_ORDER.map((source) => layers[source]?.orchestrator),
    host
  )
}

export function resolveOrchestratorGameRewardWeights(
  layers: Partial<Record<Exclude<OrchestratorGameSource, 'default'>, OrchestratorGameLayer>>
): GameRewardWeights {
  return resolveGameRewardWeights(
    ORCHESTRATOR_GAME_LAYER_ORDER.map((source) => layers[source]?.rewardWeights)
  )
}

const isMode = (value: unknown): value is OrchestratorGameMode =>
  typeof value === 'string' && (ORCHESTRATOR_GAME_MODES as readonly string[]).includes(value)

export function parseOrchestratorGameLayer(raw: unknown): {
  layer: OrchestratorGameLayer
  warnings: string[]
} {
  if (raw === undefined || raw === null) {
    return { layer: {}, warnings: [] }
  }
  if (typeof raw !== 'object' || Array.isArray(raw)) {
    return { layer: {}, warnings: ['orchestratorGame must be a mapping'] }
  }
  const layer: OrchestratorGameLayer = {}
  const warnings: string[] = []
  for (const [key, value] of Object.entries(raw)) {
    if (key === 'mode') {
      if (isMode(value)) {
        layer.mode = value
      } else {
        warnings.push(`orchestratorGame.mode must be one of ${ORCHESTRATOR_GAME_MODES.join(', ')}`)
      }
    } else if (key === 'scene') {
      if (typeof value === 'string' && value.trim() !== '') {
        layer.scene = value.trim()
      } else {
        warnings.push('orchestratorGame.scene must be a non-empty scene id')
      }
    } else if (key === 'openLinks') {
      if (value === 'orca' || value === 'system') {
        layer.openLinks = value
      } else {
        warnings.push('orchestratorGame.openLinks must be orca or system')
      }
    } else if (isLookKey(key)) {
      const checked = lookFieldOf(key, value)
      if (checked.warning === undefined) {
        Object.assign(layer, { [key]: checked.value })
      } else {
        warnings.push(checked.warning)
      }
    } else if (
      key === 'show' ||
      key === 'band' ||
      key === 'hud' ||
      key === 'rewards' ||
      key === 'tracker'
    ) {
      if (typeof value === 'boolean') {
        layer[key] = value
      } else {
        warnings.push(`orchestratorGame.${key} must be true or false`)
      }
    } else if (Object.hasOwn(ORCHESTRATOR_GAME_SECTION_PARSERS, key)) {
      const parsed =
        ORCHESTRATOR_GAME_SECTION_PARSERS[key as keyof typeof ORCHESTRATOR_GAME_SECTION_PARSERS](
          value
        )
      warnings.push(...parsed.warnings)
      if (parsed.value !== undefined) {
        Object.assign(layer, { [key]: parsed.value })
      }
    } else {
      warnings.push(`orchestratorGame.${key} is not a known setting`)
    }
  }
  return { layer, warnings }
}

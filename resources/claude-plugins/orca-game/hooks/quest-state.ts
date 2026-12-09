import type { GameConfig, GameRender, GameSources } from '../types'
import { DEFAULT_GAME_CONFIG, effectiveConfigOf } from './game-config'
import { dayOf } from './hd-daylight'
import type { LiveTurn } from './live-line'
import type { FlowPhase } from './quest-policy'
import { sceneOf, type SceneDefinition, type ScenePhase } from './scenes/index'
import { themedSceneOf } from './scenes/scene-theme'

type QuestRuntime = {
  envConfig: GameConfig
  liveConfig: Partial<GameConfig>
  liveSources: GameSources
  modeOverride: GameConfig['mode'] | undefined
  renderOverride: GameRender | undefined
  tick: number
  phase: FlowPhase | undefined
  fleetPhase: FlowPhase | undefined
  isTabsMigrationAsked: boolean
  caption: string
  notes: Set<string>
  replies: Set<string>
  /** Each heading's phase and time as first drawn, so scrolling back never repaints it. */
  cardHeads: Map<string, { phase: ScenePhase; time: string }>
  /** The main loop's latest turn; undefined before one runs here or after an interrupt. */
  turn: LiveTurn | undefined
  /** The time hd's day and night read, sampled from `$.clock`; 0 until the first sample. */
  clockMs: number
  /** Who heads this pane's replies and live line: the member's character, or the lead's. */
  speaker: string | undefined
}

// Module state: a hot reload starts it over, which only costs the scene its current pose.
export const quest: QuestRuntime = {
  envConfig: DEFAULT_GAME_CONFIG,
  liveConfig: {},
  liveSources: {},
  modeOverride: undefined,
  renderOverride: undefined,
  tick: 0,
  phase: undefined,
  fleetPhase: undefined,
  isTabsMigrationAsked: false,
  caption: '',
  notes: new Set<string>(),
  replies: new Set<string>(),
  cardHeads: new Map<string, { phase: ScenePhase; time: string }>(),
  turn: undefined,
  clockMs: 0,
  speaker: undefined
}

export const gameConfig = (): GameConfig =>
  effectiveConfigOf(quest.envConfig, quest.liveConfig, quest.modeOverride, quest.renderOverride)

/** The config without this session's /quest overrides: what Orca's layers and the launch env say. */
export const configuredConfig = (): GameConfig =>
  effectiveConfigOf(quest.envConfig, quest.liveConfig, undefined)

/** The configured scene in the project's chosen theme, else its theme of the day on the project's
 *  timezone; a day theme waits for the first clock read. */
export const currentScene = (): SceneDefinition => {
  const config = gameConfig()
  return themedSceneOf(
    sceneOf(config.scene),
    quest.clockMs === 0 ? undefined : dayOf(quest.clockMs, config.timezone),
    config.sceneTheme
  )
}

export const shownPhase = (): FlowPhase | undefined => quest.phase ?? quest.fleetPhase

export const shownSpeaker = (): string | undefined => quest.speaker

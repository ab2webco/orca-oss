import type { GameConfig, GameRender, GameSources } from '../types'
import { demoFrameOf, type DemoFrame } from './demo'
import { DEFAULT_GAME_CONFIG, effectiveConfigOf } from './game-config'
import { localizedNameOf } from './game-strings'
import { dayOf } from './hd-daylight'
import type { LeadState } from './lead-state'
import type { LiveTurn } from './live-line'
import type { Action, FlowPhase } from './quest-policy'
import type { Reaction } from './scene'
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
  alert: string
  isDone: boolean
  action: Action | undefined
  isTabsMigrationAsked: boolean
  isDemo: boolean
  demoStep: number
  demoAt: number
  caption: string
  captionAt: number
  reaction: { kind: Reaction['kind']; at: number } | undefined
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
  /** This pane's own state as the lead; undefined in a member's pane or before the first refresh. */
  leadState: LeadState | undefined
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
  alert: '',
  isDone: false,
  action: undefined,
  isTabsMigrationAsked: false,
  isDemo: false,
  demoStep: 0,
  demoAt: 0,
  caption: '',
  captionAt: 0,
  reaction: undefined,
  notes: new Set<string>(),
  replies: new Set<string>(),
  cardHeads: new Map<string, { phase: ScenePhase; time: string }>(),
  turn: undefined,
  clockMs: 0,
  speaker: undefined,
  leadState: undefined
}

export const gameConfig = (): GameConfig =>
  effectiveConfigOf(quest.envConfig, quest.liveConfig, quest.modeOverride, quest.renderOverride)

/** The config without this session's /quest overrides: what Orca's layers and the launch env say. */
export const configuredConfig = (): GameConfig =>
  effectiveConfigOf(quest.envConfig, quest.liveConfig, undefined)

/** The configured scene in its theme of the day, on the project's timezone; plain until the clock is read. */
export const currentScene = (): SceneDefinition =>
  themedSceneOf(
    sceneOf(gameConfig().scene),
    quest.clockMs === 0 ? undefined : dayOf(quest.clockMs, gameConfig().timezone)
  )

// Why past the first: the roster's first name is the hero's, who wears the phase costume.
export const demoNow = (): DemoFrame =>
  demoFrameOf(
    quest.demoStep,
    (currentScene().roster ?? []).slice(1).map((name) => localizedNameOf(name))
  )

export const shownPhase = (): FlowPhase | undefined =>
  quest.isDemo ? demoNow().phase : (quest.phase ?? quest.fleetPhase)

// Why not isDone for a lead: moving tickets and merging is how it orchestrates, not a finish.
export const shownResting = (): boolean => {
  if (quest.isDemo) {
    return demoNow().isResting
  }
  return quest.leadState === undefined ? quest.isDone : quest.leadState === 'sleeping'
}

export const shownSpeaker = (): string | undefined => (quest.isDemo ? undefined : quest.speaker)

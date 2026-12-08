import type { EngineInterface } from 'claude-code'

import type { GameConfig, GameSources } from '../types'
import { DEMO_STEP_TICKS } from './demo'
import { gameConfigOfEnv, isAbsorbingConfig } from './game-config'
import { gameLocaleOf, setGameLocale } from './game-strings'
import { restoredNotesOf, type FlowPhase, type StoredRow } from './quest-policy'
import { bumpLive, isLiveTicking, LIVE_EVERY_TICKS } from './live-turn'
import { setLaunchRole } from './member-pane'
import { gameConfig, quest } from './quest-state'
import { SCENE_TICK_MS } from './scene'

export {
  configuredConfig,
  currentScene,
  demoNow,
  gameConfig,
  quest,
  shownPhase
} from './quest-state'

// Why: hd's day and night move by minutes, so the clock is read about every 30 seconds, not every tick.
const CLOCK_EVERY_TICKS = 250

let loading: Promise<void> | undefined
let publishedAbsorbing: boolean | undefined
let ticker: { cancel(): void } | undefined

const ABSORBING = { plugin: 'orca-game', key: 'absorbing' } as const

// Why: Jev reads the env once; this follows /quest and Orca's live config so it never draws twice or not at all.
export async function publishAbsorbing($: EngineInterface): Promise<void> {
  const absorbing = isAbsorbingConfig(gameConfig())
  if (absorbing === publishedAbsorbing) {
    return
  }
  publishedAbsorbing = absorbing
  await $.state.set(ABSORBING, absorbing).catch(() => {
    publishedAbsorbing = undefined
  })
}

export function questFleet($: EngineInterface, aggregate: FlowPhase | undefined): void {
  if (aggregate === quest.fleetPhase) {
    return
  }
  quest.fleetPhase = aggregate
  $.ui.invalidate('ui.render')
}

export function questLiveConfig(
  $: EngineInterface,
  live: Partial<GameConfig>,
  sources: GameSources = {}
): void {
  quest.liveSources = sources
  if (JSON.stringify(live) === JSON.stringify(quest.liveConfig)) {
    return
  }
  quest.liveConfig = live
  $.ui.invalidate('ui.render')
  void publishAbsorbing($)
}

async function repaint($: EngineInterface): Promise<void> {
  quest.tick += 1
  if (quest.tick % LIVE_EVERY_TICKS === 0 && isLiveTicking()) {
    await bumpLive($)
  }
  if (quest.tick % CLOCK_EVERY_TICKS === 0) {
    quest.clockMs = await $.clock.now().catch(() => quest.clockMs)
  }
  if (quest.isDemo && quest.tick - quest.demoAt >= DEMO_STEP_TICKS) {
    quest.demoAt = quest.tick
    quest.demoStep += 1
    $.ui.invalidate('ui.render')
  }
}

async function load($: EngineInterface): Promise<void> {
  // The engine lists what a mod reads only from literal names.
  const [mode, scene, hud, rewards, render, timezone, locale, role] = await Promise.all([
    $.env.get('ORCA_GAME_MODE').catch(() => undefined),
    $.env.get('ORCA_GAME_SCENE').catch(() => undefined),
    $.env.get('ORCA_GAME_HUD').catch(() => undefined),
    $.env.get('ORCA_GAME_REWARDS').catch(() => undefined),
    $.env.get('ORCA_GAME_RENDER').catch(() => undefined),
    $.env.get('ORCA_GAME_TIMEZONE').catch(() => undefined),
    $.env.get('ORCA_GAME_LOCALE').catch(() => undefined),
    $.env.get('ORCA_GAME_ROLE').catch(() => undefined)
  ])
  setGameLocale(gameLocaleOf(locale))
  setLaunchRole(role)
  quest.envConfig = gameConfigOfEnv({
    ORCA_GAME_MODE: mode,
    ORCA_GAME_SCENE: scene,
    ORCA_GAME_HUD: hud,
    ORCA_GAME_REWARDS: rewards,
    ORCA_GAME_RENDER: render,
    ORCA_GAME_TIMEZONE: timezone
  })
  await publishAbsorbing($)
  quest.clockMs = await $.clock.now().catch(() => 0)
  const rows = (await $.session.messages().catch(() => [])) as readonly StoredRow[]
  const restored = restoredNotesOf(rows)
  for (const key of restored.notes) {
    quest.notes.add(key)
  }
  for (const key of restored.replies) {
    quest.replies.add(key)
  }
  ticker ??= $.clock.every(SCENE_TICK_MS, () => void repaint($).catch(() => undefined))
  $.ui.invalidate('ui.render')
}

export function ready($: EngineInterface): Promise<void> {
  loading ??= load($).catch(() => undefined)
  return loading
}

export function startDemo(): void {
  quest.isDemo = true
  quest.demoStep = 0
  quest.demoAt = quest.tick
  if (gameConfig().mode === 'off') {
    quest.modeOverride = 'on'
  }
}

export function resetQuest(): void {
  loading = undefined
  publishedAbsorbing = undefined
  for (const store of [quest.notes, quest.replies]) {
    store.clear()
  }
  quest.cardHeads.clear()
  Object.assign(quest, {
    phase: undefined,
    fleetPhase: undefined,
    isDone: false,
    isTabsMigrationAsked: false,
    isDemo: false,
    caption: '',
    speaker: undefined,
    turn: undefined,
    leadState: undefined
  })
}

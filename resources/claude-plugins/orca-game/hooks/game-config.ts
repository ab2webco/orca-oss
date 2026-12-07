import type { GameConfig, GameMode, GameRender } from '../types'
import type { GameViewId } from './game-view'
import { isGameRender, lookConfigOf, LOCAL_TIMEZONE } from './game-render'
import { httpUrlOf } from './http-url'
import { isQuestMode } from './quest-policy'
import { DEFAULT_SCENE_ID } from './scenes/index'

export const DEFAULT_GAME_CONFIG: GameConfig = {
  mode: 'on',
  scene: DEFAULT_SCENE_ID,
  hud: true,
  rewards: true,
  openLinks: 'orca',
  render: 'classic',
  timezone: LOCAL_TIMEZONE
}

export const GAME_ENV_KEYS = [
  'ORCA_GAME_MODE',
  'ORCA_GAME_SCENE',
  'ORCA_GAME_HUD',
  'ORCA_GAME_REWARDS',
  'ORCA_GAME_RENDER',
  'ORCA_GAME_TIMEZONE'
] as const

export type GameEnv = Partial<Record<(typeof GAME_ENV_KEYS)[number], string | null | undefined>>

const flagOf = (value: string | null | undefined, fallback: boolean): boolean => {
  const said = value?.trim().toLowerCase()
  if (said === '1' || said === 'true') {
    return true
  }
  return said === '0' || said === 'false' ? false : fallback
}

export const gameConfigOfEnv = (env: GameEnv): GameConfig => {
  const mode = env.ORCA_GAME_MODE?.trim().toLowerCase()
  const scene = env.ORCA_GAME_SCENE?.trim() ?? ''
  const look = lookConfigOf({
    render: env.ORCA_GAME_RENDER?.trim().toLowerCase(),
    timezone: env.ORCA_GAME_TIMEZONE?.trim()
  })
  return {
    mode: isQuestMode(mode) ? mode : DEFAULT_GAME_CONFIG.mode,
    scene: scene === '' ? DEFAULT_GAME_CONFIG.scene : scene,
    hud: flagOf(env.ORCA_GAME_HUD, DEFAULT_GAME_CONFIG.hud),
    rewards: flagOf(env.ORCA_GAME_REWARDS, DEFAULT_GAME_CONFIG.rewards),
    openLinks: DEFAULT_GAME_CONFIG.openLinks,
    render: look.render ?? DEFAULT_GAME_CONFIG.render,
    timezone: look.timezone ?? DEFAULT_GAME_CONFIG.timezone
  }
}

// The env is the launch snapshot, Orca's live answer can change since, and /quest wins for the session.
export const effectiveConfigOf = (
  env: GameConfig,
  live: Partial<GameConfig>,
  modeOverride: GameMode | undefined,
  renderOverride?: GameRender
): GameConfig => ({
  ...env,
  ...live,
  ...(modeOverride === undefined ? {} : { mode: modeOverride }),
  ...(isGameRender(renderOverride) ? { render: renderOverride } : {})
})

/** The game draws other plugins' lines only while it is on screen: a mode and its band. */
export const isAbsorbingConfig = (config: GameConfig): boolean =>
  config.mode !== 'off' && config.hud

const ABSOLUTE_PATH = /^(?:\/|[A-Za-z]:[\\/])/

// Why: on Linux a bare `orca` is the GNOME screen reader; only the absolute path Orca hands over is run.
const cliOf = (cli: string | null | undefined): string | undefined => {
  const path = cli?.trim() ?? ''
  return ABSOLUTE_PATH.test(path) ? path : undefined
}

export const gameStateArgvOf = (cli: string | null | undefined): readonly string[] | undefined => {
  const path = cliOf(cli)
  return path === undefined ? undefined : [path, 'game', 'state', '--json']
}

export const gameFleetArgvOf = (cli: string | null | undefined): readonly string[] | undefined => {
  const path = cliOf(cli)
  return path === undefined ? undefined : [path, 'game', 'fleet']
}

/** Pays the old countdown's kept offers on the host; a JSON list, since an id may hold a comma. */
export const gameArcadeMigrateArgvOf = (
  cli: string | null | undefined,
  offers: readonly string[]
): readonly string[] | undefined => {
  const path = cliOf(cli)
  return path === undefined
    ? undefined
    : [path, 'game', 'arcade', 'migrate', '--offers', JSON.stringify(offers), '--json']
}

/** Reports the rewards this pane toasted, so the lead's panel bar moves with them (ORCA-1264). */
export const gameXpArgvOf = (
  cli: string | null | undefined,
  rewards: readonly { id: string; kind: string; xp: number; label: string }[]
): readonly string[] | undefined => {
  const path = cliOf(cli)
  // Why the host's bounds: one reward it would refuse must not cost the others.
  const sent = rewards
    .filter((one) => one.id.length <= 400)
    .slice(0, 50)
    .map(({ id, kind, xp, label }) => ({ id, kind, xp, label: label.slice(0, 200) }))
  return path === undefined
    ? undefined
    : [path, 'game', 'xp', '--rewards', JSON.stringify(sent), '--json']
}

export const gameWatchArgvOf = (cli: string | null | undefined): readonly string[] | undefined => {
  const path = cliOf(cli)
  return path === undefined ? undefined : [path, 'game', 'watch']
}

export const gameLeadWatchArgvOf = (
  cli: string | null | undefined
): readonly string[] | undefined => {
  const watch = gameWatchArgvOf(cli)
  return watch === undefined ? undefined : [...watch, '--lead']
}

// Orca issues `term_<uuid>`; the shape also keeps a handle from ever reading as a CLI flag.
const TERMINAL_HANDLE = /^term_[A-Za-z0-9_-]{1,128}$/

export const isTerminalHandle = (value: unknown): value is string =>
  typeof value === 'string' && TERMINAL_HANDLE.test(value)

// Orca issues paired environment ids as UUIDs; the shape keeps one from reading as a CLI flag.
const ENVIRONMENT_ID = /^[A-Za-z0-9][A-Za-z0-9_-]{0,127}$/

export const isEnvironmentId = (value: unknown): value is string =>
  typeof value === 'string' && ENVIRONMENT_ID.test(value)

/** Focuses a pane; `on` opens a paired host's terminal in this window instead. */
export const terminalFocusArgvOf = (
  cli: string | null | undefined,
  handle: string,
  on?: string
): readonly string[] | undefined => {
  const path = cliOf(cli)
  if (path === undefined || !isTerminalHandle(handle)) {
    return undefined
  }
  if (on === undefined) {
    return [path, 'terminal', 'focus', '--terminal', handle, '--json']
  }
  return isEnvironmentId(on)
    ? [path, 'terminal', 'focus', '--terminal', handle, '--on', on, '--json']
    : undefined
}

// Why the shape: the ticket is a CLI value, so it must never read as a flag.
const TICKET_ID = /^[A-Za-z][A-Za-z0-9]*-\d+$/

/** Wakes or reopens one paused member the way `orca game resume-members` does (ORCA-915). */
export const resumeMembersArgvOf = (
  cli: string | null | undefined,
  ticket: string
): readonly string[] | undefined => {
  const path = cliOf(cli)
  return path === undefined || !TICKET_ID.test(ticket)
    ? undefined
    : [path, 'game', 'resume-members', '--tickets', ticket, '--json']
}

/** Reads the lead's effort plan for this member's ticket (ORCA-1242). */
export const gamePlanArgvOf = (
  cli: string | null | undefined,
  ticket: string
): readonly string[] | undefined => {
  const path = cliOf(cli)
  return path === undefined || !TICKET_ID.test(ticket)
    ? undefined
    : [path, 'game', 'plan', ticket, '--json']
}

/** `orca plane issue <ticket> --json` or Linear's, which the steward reads a ticket's text from. */
export const ticketIssueArgvOf = (
  cli: string | null | undefined,
  tracker: 'plane' | 'linear',
  ticket: string
): readonly string[] | undefined => {
  const path = cliOf(cli)
  return path === undefined || !TICKET_ID.test(ticket)
    ? undefined
    : [path, tracker, 'issue', ticket, '--json']
}

/** Asks Orca to open a link in the desktop's system browser, where the person is signed in. */
export const openLinkArgvOf = (
  cli: string | null | undefined,
  url: string
): readonly string[] | undefined => {
  const path = cliOf(cli)
  return path === undefined || httpUrlOf(url) === undefined
    ? undefined
    : [path, 'game', 'open-link', '--url', url, '--json']
}

/** Opens a link in a browser tab of the game's worktree, the same on every platform Orca runs on. */
export const tabCreateArgvOf = (
  cli: string | null | undefined,
  url: string,
  worktreeId: string
): readonly string[] | undefined => {
  const path = cliOf(cli)
  if (path === undefined || httpUrlOf(url) === undefined) {
    return undefined
  }
  const worktree = worktreeId === '' ? [] : ['--worktree', `id:${worktreeId}`]
  return [path, 'tab', 'create', '--url', url, ...worktree, '--json']
}

/** Stores a view beyond this pane; Orca writes the project's or the global Settings layer. */
export const gameViewArgvOf = (
  cli: string | null | undefined,
  view: GameViewId,
  scope: 'project' | 'global'
): readonly string[] | undefined => {
  const path = cliOf(cli)
  return path === undefined ? undefined : [path, 'game', 'view', view, '--scope', scope, '--json']
}

export const gameHideTabArgvOf = (
  cli: string | null | undefined,
  tab: 'prs'
): readonly string[] | undefined => {
  const path = cliOf(cli)
  return path === undefined ? undefined : [path, 'game', 'hide-tab', tab, '--json']
}

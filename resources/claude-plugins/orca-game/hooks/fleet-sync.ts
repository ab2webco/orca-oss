import { atom, read, update } from 'claude-code'
import type { EngineInterface } from 'claude-code'

import type { FleetState, GameState, RecentReward } from '../types'
import { syncActionCommands } from './action-commands'
import { ADVISOR_REPORT_ENV, advisorPinsOf, advisorReportOf, withSteward } from './advisor-report'
import { advisorLogOf, readJevAdvisor } from './advisor-state'
import { celebrateArcadeOnUnlock, migrateKeptArcadeOffers } from './arcade-unlock'
import { runCli } from './orca-cli-run'
import {
  gameArcadeMigrateArgvOf,
  gameFleetArgvOf,
  gameHideTabArgvOf,
  gameXpArgvOf,
  gameStateArgvOf,
  gameViewArgvOf,
  openLinkArgvOf,
  tabCreateArgvOf,
  resumeMembersArgvOf,
  terminalFocusArgvOf
} from './game-config'
import { gameStateOf, parseGameState } from './game-state'
import type { GameViewId } from './game-view'
import { gameLocale, gameStrings, setGameLocale } from './game-strings'
import { setTerminalAppearance, setTerminalStatusColors } from './terminal-palette'
import { raiseTeamEvent, syncHdTeam } from './hd-team'
import { fleetPhaseOf, partyOf } from './party'
import { isLeadStarted } from './lead-started'
import { runningLeadSubagents, withLeadSubagents } from './lead-subagents'
import { isPaneSession } from './pane-session'
import { projectKeyOf } from './panel-layout'
import { migrateHiddenReviews } from './panel-layout-store'
import { teamEventsOf } from './team-events'
import {
  clawdReact,
  demoNow,
  gameConfig,
  quest,
  questFleet,
  questLiveConfig
} from './quest-runtime'
import { fleetNoteOf } from './fleet-age'
import { earnedRewardsOf } from './fleet-rewards'
import { RECENT_KEY, recentRewardsOf, withRecent } from './recent-rewards'
import { awardXp, hostTeamXpOf, levelOf, signedXpOf, xpLedgerOf, type Reward } from './rewards'
import { setContributedScenes } from './scenes/index'

export const POLL_EVERY_MS = 30000
const STUCK_MS = 60000
// Why longer: a lead's state reads GitHub and paired hosts, and a cut read only keeps the old fleet.
const STATE_TIMEOUT_MS = 45000
// Why sooner than the poll: a failed read leaves the band drawing an old fleet.
const RETRY_MS = 10000
const XP_KEY = 'xp-ledger'

const EMPTY: FleetState = { isLoading: false, refreshedAt: 0, state: null, note: '', xp: 0 }

export const fleet = atom({ plugin: 'orca-game', key: 'fleet' } as const, EMPTY)

// Why: a hot reload keeps the atom, so its state may have the shape an older mod stored.
async function readFleet($: EngineInterface): Promise<FleetState> {
  const v = await read($, fleet)
  return { ...v, state: v.state === null ? null : (gameStateOf(v.state) ?? null) }
}

// Module state: whether Orca holds a report from this pane that a Jev gone quiet must take back.
let hasReportedAdvisor = false

/** Jev's model, effort and Orca's pins for this pane's lead; nothing while Jev never published. */
async function advisorEnvOf($: EngineInterface): Promise<Record<string, string>> {
  // Why: a claude started inside the pane polls for it too, and its Jev is not the pane's.
  if (!(await isPaneSession($))) {
    return {}
  }
  const advisor = await readJevAdvisor($, quest.tick).catch(() => null)
  if (advisor === null && !hasReportedAdvisor) {
    return {}
  }
  const [pins, log] = await Promise.all([advisorPinsOf($), advisorLogOf($)])
  hasReportedAdvisor = advisor !== null
  return { [ADVISOR_REPORT_ENV]: advisorReportOf(advisor, pins, log.decisions) }
}

async function readState($: EngineInterface): Promise<GameState | undefined> {
  const argv = gameStateArgvOf(await $.env.get('ORCA_GAME_CLI').catch(() => undefined))
  const out = await runCli($, argv, await withSteward($, await advisorEnvOf($)), STATE_TIMEOUT_MS)
  return out?.exitCode === 0 ? parseGameState(out.stdout) : undefined
}

/** What a fresh `orca game state --json` answered, for a report the person asked for. */
export type GameStateOutput =
  | { kind: 'missing' }
  | { kind: 'failed'; reason: string }
  | { kind: 'ok'; stdout: string }

export async function readGameStateOutput($: EngineInterface): Promise<GameStateOutput> {
  const argv = gameStateArgvOf(await $.env.get('ORCA_GAME_CLI').catch(() => undefined))
  if (argv === undefined) {
    return { kind: 'missing' }
  }
  const out = await runCli($, argv)
  if (out === undefined) {
    return { kind: 'failed', reason: `${argv[0]} could not be started` }
  }
  if (out.exitCode !== 0) {
    const line = (out.stderr.trim() || out.stdout.trim()).split('\n')[0]?.trim() ?? ''
    return { kind: 'failed', reason: `exit ${out.exitCode}${line === '' ? '' : `: ${line}`}` }
  }
  return { kind: 'ok', stdout: out.stdout }
}

async function sendKeptOffers($: EngineInterface, offers: readonly string[]): Promise<boolean> {
  const cli = await $.env.get('ORCA_GAME_CLI').catch(() => undefined)
  const out = await runCli($, gameArcadeMigrateArgvOf(cli, offers))
  if (out?.exitCode !== 0) {
    return false
  }
  try {
    const reply: unknown = JSON.parse(out.stdout)
    return typeof reply === 'object' && reply !== null && 'ok' in reply && reply.ok === true
  } catch {
    return false
  }
}

/** What `orca game fleet` prints for this pane's project; undefined when Orca could not answer. */
export async function readFleetText($: EngineInterface): Promise<string | undefined> {
  const cli = await $.env.get('ORCA_GAME_CLI').catch(() => undefined)
  const out = await runCli($, gameFleetArgvOf(cli))
  return out?.exitCode === 0 && out.stdout.trim() !== '' ? out.stdout.trim() : undefined
}

/** Brings a teammate's Orca pane forward, or with `on` a paired host's; false when Orca could not. */
export async function focusTerminal(
  $: EngineInterface,
  handle: string,
  on?: string
): Promise<boolean> {
  const cli = await $.env.get('ORCA_GAME_CLI').catch(() => undefined)
  const out = await runCli($, terminalFocusArgvOf(cli, handle, on))
  return out?.exitCode === 0
}

// Why longer: a member's host waits up to 30 s for its agent to start, past the usual 15 s.
const RESUME_TIMEOUT_MS = 90_000

/** Runs `game resume-members` for one ticket; undefined when the CLI could not run (ORCA-915). */
export async function resumeMemberTicket(
  $: EngineInterface,
  ticket: string
): Promise<{ ok: boolean; stdout: string } | undefined> {
  const cli = await $.env.get('ORCA_GAME_CLI').catch(() => undefined)
  const out = await runCli($, resumeMembersArgvOf(cli, ticket), {}, RESUME_TIMEOUT_MS)
  return out && { ok: out.exitCode === 0, stdout: out.stdout }
}

/** Opens a link where the project asks: the system browser, else (or when that fails) an Orca tab. */
export async function openGameLink(
  $: EngineInterface,
  url: string,
  worktreeId: string
): Promise<boolean> {
  const cli = await $.env.get('ORCA_GAME_CLI').catch(() => undefined)
  const external = gameConfig().openLinks === 'system' ? openLinkArgvOf(cli, url) : undefined
  if (external !== undefined) {
    const out = await runCli($, external)
    // Why fall back: an older Orca or a host with no desktop has no system browser to offer.
    if (out?.exitCode === 0) {
      return true
    }
  }
  const out = await runCli($, tabCreateArgvOf(cli, url, worktreeId))
  return out?.exitCode === 0
}

/** Asks Orca to store a view for this project or every project; false when it could not. */
export async function storeGameView(
  $: EngineInterface,
  view: GameViewId,
  scope: 'project' | 'global'
): Promise<boolean> {
  const cli = await $.env.get('ORCA_GAME_CLI').catch(() => undefined)
  const out = await runCli($, gameViewArgvOf(cli, view, scope))
  return out?.exitCode === 0
}

// Why once a session: an older Orca refuses the command, and the poll must not ask every 30 s.
async function migrateTabsOnce($: EngineInterface, state: GameState): Promise<void> {
  if (quest.isTabsMigrationAsked || state.role !== 'lead' || state.worktree === null) {
    return
  }
  quest.isTabsMigrationAsked = true
  const cli = await $.env.get('ORCA_GAME_CLI').catch(() => undefined)
  await migrateHiddenReviews($, projectKeyOf(state.worktree.id), async () => {
    const out = await runCli($, gameHideTabArgvOf(cli, 'prs'))
    return out?.exitCode === 0
  })
}

type Score = { xp: number; recent: readonly RecentReward[] }

/** The lead's team total after this pane's rewards; undefined when Orca keeps none. */
async function reportXp(
  $: EngineInterface,
  awarded: readonly Reward[]
): Promise<number | undefined> {
  const cli = await $.env.get('ORCA_GAME_CLI').catch(() => undefined)
  const out = await runCli($, gameXpArgvOf(cli, awarded))
  return out?.exitCode === 0 ? hostTeamXpOf(out.stdout) : undefined
}

async function syncXp(
  $: EngineInterface,
  before: GameState | null,
  next: GameState
): Promise<Score> {
  const [stored, kept] = await Promise.all([
    $.store.get(XP_KEY).then(xpLedgerOf, () => xpLedgerOf(undefined)),
    $.store.get(RECENT_KEY).then(recentRewardsOf, () => [])
  ])
  const earned = earnedRewardsOf(before, next)
  const now = await $.clock.now()
  const { ledger, awarded } = awardXp(stored, earned, now)
  // Why the host's total: the panel's level bar shows it, and the score line must agree (ORCA-1264).
  if (awarded.length === 0) {
    return { xp: next.teamXp?.total ?? stored.total, recent: kept }
  }
  const xp = (await reportXp($, awarded)) ?? next.teamXp?.total ?? ledger.total
  const gained = awarded.reduce((total, one) => total + one.xp, 0)
  const recent = withRecent(kept, awarded, now)
  await $.store.set(XP_KEY, ledger).catch(() => undefined)
  await $.store.set(RECENT_KEY, recent).catch(() => undefined)
  for (const one of awarded) {
    $.ui.toast(`${signedXpOf(one.xp)} XP · ${one.label}`)
  }
  const art = gameStrings().art
  const merged = awarded.find((one) => one.kind === 'review-merged')?.review
  if (merged !== undefined) {
    raiseTeamEvent($, 'merged', art.mergedFloat(merged))
  } else {
    raiseTeamEvent($, 'xp', `${signedXpOf(gained)} ${art.xp}`)
  }
  if (levelOf(xp).level > levelOf(xp - gained).level) {
    clawdReact($, 'level')
  }
  return { xp, recent }
}

export async function refresh($: EngineInterface): Promise<void> {
  const before = await readFleet($)
  const startedAt = await $.clock.now()
  await update($, fleet, (s) => ({ ...s, isLoading: true, refreshedAt: startedAt }))
  const next = await readState($)
  if (next !== undefined) {
    if (setContributedScenes(next.extensions.scenes.map((one) => one.definition))) {
      $.ui.invalidate('ui.render')
    }
    // Why: ORCA_GAME_LOCALE is fixed at launch; the state carries a UI language changed since.
    if (next.locale !== undefined && next.locale !== gameLocale()) {
      setGameLocale(next.locale)
      $.ui.invalidate('ui.render')
    }
    const isLookChanged = next.appearance !== undefined && setTerminalAppearance(next.appearance)
    const isColorChanged =
      next.statusColors !== undefined && setTerminalStatusColors(next.statusColors)
    if (isLookChanged || isColorChanged) {
      $.ui.invalidate('ui.render')
    }
    questLiveConfig($, next.config, next.sources)
    await migrateTabsOnce($, next).catch(() => undefined)
  }
  const config = gameConfig()
  const kept: Score = { xp: before.xp, recent: before.recent ?? [] }
  const { xp, recent } =
    next !== undefined && config.rewards
      ? await syncXp($, before.state, next).catch(() => kept)
      : kept
  const note = next === undefined ? gameStrings().text.unavailable : (next.warnings[0] ?? '')
  const doneAt = await $.clock.now()
  await update($, fleet, (s) => ({
    ...s,
    isLoading: false,
    refreshedAt: doneAt,
    state: next ?? s.state,
    stateAt: next === undefined ? s.stateAt : doneAt,
    isStale: next === undefined && s.state !== null,
    note,
    xp,
    recent
  }))
  quest.clockMs = doneAt
  if (next === undefined && before.state !== null) {
    $.clock.after(RETRY_MS, () => void refreshSoon($).catch(() => undefined))
  }
  if (next !== undefined) {
    syncHdTeam(next, config.rewards)
    for (const one of teamEventsOf(before.state, next)) {
      raiseTeamEvent($, one.kind, one.text)
    }
    await syncActionCommands($, next.actions ?? []).catch(() => undefined)
    const waiting = next.agents.find((agent) => !agent.isLeader && agent.state === 'waiting')
    questFleet($, fleetPhaseOf(partyOf(next, config.rewards)), waiting?.displayName ?? '')
    if (config.rewards) {
      await celebrateArcadeOnUnlock($, before.state, next).catch(() => undefined)
    }
    await migrateKeptArcadeOffers($, next, (offers) => sendKeptOffers($, offers)).catch(
      () => undefined
    )
  }
}

// Module state: a refresh asked for while one ran, which read the fleet before that change.
let isRefreshOwed = false

export async function refreshSoon($: EngineInterface): Promise<void> {
  if (quest.isDemo) {
    return
  }
  const state = await read($, fleet)
  if (state.isLoading && (await $.clock.now()) - state.refreshedAt < STUCK_MS) {
    isRefreshOwed = true
    return
  }
  isRefreshOwed = false
  void refresh($)
    .catch(() => undefined)
    .then(() => (isRefreshOwed ? refreshSoon($) : undefined))
    .catch(() => undefined)
}

export type FleetView = FleetState & { isDemo: boolean }

export async function viewOf($: EngineInterface): Promise<FleetView> {
  const v = await readFleet($)
  if (!quest.isDemo) {
    const now = await $.clock.now()
    const state =
      v.state && withLeadSubagents(v.state, runningLeadSubagents, now, await isLeadStarted($))
    return { ...v, state, note: fleetNoteOf(v, now), isDemo: false }
  }
  const frame = demoNow()
  return { ...v, state: frame.state, xp: frame.xp, note: '', isLoading: false, isDemo: true }
}

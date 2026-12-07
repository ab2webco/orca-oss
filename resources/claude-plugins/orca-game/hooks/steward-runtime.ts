import type { EngineInterface } from 'claude-code'

import type { AdvisorPins } from './advisor-report'
import { isLeadStarted } from './lead-started'
import { isPaneSession } from './pane-session'
import type { CacheEnv, CacheGate, CacheState } from './steward-cache'
import { CACHE_TRACK_START, STEWARD_PHASE_TURNS, type CacheTrack } from './steward-cache-track'
import type { StewardJudgeBudget } from './steward-judge'
import {
  STEWARD_STORE_KEY,
  stewardLogWith,
  stewardSessionsWith,
  type StewardCacheNote,
  type StewardDecision,
  type StewardPlanSource,
  type StewardPlanState,
  type StewardRecord
} from './steward-record'
import {
  STEWARD_HIGH_RISK_PATHS,
  type StewardPhase,
  type StewardPick,
  type StewardPlanPhase,
  type StewardTrack
} from './steward-rules'
import type { StewardUsageRow } from './steward-usage'

// The steward's state for one member or lead session (ORCA-1242, ORCA-1606) and its decisions' log.

export type Runtime = {
  /** `lead` once this session ran the lead rules, read again at each turn's start. */
  role: 'member' | 'lead' | 'other' | null
  base: StewardPick | null
  pins: AdvisorPins
  pick: StewardPick | null
  track: StewardTrack
  ticket: string | null
  title: string
  /** The ticket's description from the tracker; empty until read, or when no tracker answered. */
  description: string
  /** The ticket and title the lead's brief named, read from the member's prompt (ORCA-1602). */
  brief: { ticket: string; title: string } | null
  /** The tracker read in flight, which the first judgment waits for. */
  ticketRead: Promise<void> | null
  plan: StewardPlanPhase[] | null
  riskyPaths: readonly string[]
  planState: StewardPlanState
  planSource: StewardPlanSource
  planReadAt: number | null
  budget: StewardJudgeBudget
  quota: number
  tools: string[]
  /** Main tool calls so far; the first judgment waits for STEWARD_JUDGE_AFTER_TOOLS of them. */
  toolCalls: number
  standDown: 'router' | 'override' | null
  /** Why it stands down; opusplan and a fallback report as `override` to an older Orca. */
  standDownWhy: StandDownWhy | null
  stepsSeen: number
  decisions: StewardDecision[]
  cache: CacheTrack
  env: CacheEnv
  /** The `model` setting is opusplan, read once per turn. */
  isOpusplan: boolean
  /** The command line set `--model opusplan`, read once per session. */
  isOpusplanFlag: boolean
  /** The session's model as the engine resolves it, read once per turn. */
  sessionModel: string
  phaseRun: { phase: StewardPhase | null; from: number }
  /** The member's usage since the last decision, which carries it to Orca (ORCA-1387). */
  usage: StewardUsageRow[]
  /** The origin of the prompt that starts the next turn, which the lead's first step reads. */
  promptOrigin: string | null
}

export type StandDownWhy = 'router' | 'opusplan' | 'fallback' | 'override'

// Module state: one member session; a hot reload starts it over from the next step.
export const runtime: Runtime = {
  role: null,
  base: null,
  pins: { model: false, effort: false },
  pick: null,
  track: { phase: null, failing: null, hasEdited: false },
  ticket: null,
  title: '',
  description: '',
  brief: null,
  ticketRead: null,
  plan: null,
  riskyPaths: STEWARD_HIGH_RISK_PATHS,
  planState: 'none-yet',
  planSource: null,
  planReadAt: null,
  budget: { calls: 0, lastAt: null },
  quota: 0,
  tools: [],
  toolCalls: 0,
  standDown: null,
  standDownWhy: null,
  stepsSeen: 0,
  decisions: [],
  cache: CACHE_TRACK_START,
  env: { login: 'subscription', ttl: '1h' },
  isOpusplan: false,
  isOpusplanFlag: false,
  sessionModel: '',
  phaseRun: { phase: null, from: 0 },
  usage: [],
  promptOrigin: null
}

export async function isMember($: EngineInterface): Promise<boolean> {
  if (runtime.role === null) {
    const role = await $.env.get('ORCA_GAME_ROLE').catch(() => undefined)
    runtime.role = role === 'member' ? 'member' : 'other'
  }
  // Why each step: after a /clear the pane's session claims its mark again here.
  return runtime.role === 'member' && (await isPaneSession($))
}

/** Whom the steward steers here: the member Orca launched, or the lead once it ran the lead rules. */
export async function steeredRoleOf(
  $: EngineInterface,
  isTurnStart: boolean
): Promise<'member' | 'lead' | null> {
  if (await isMember($)) {
    return 'member'
  }
  if (runtime.role === 'member' || !(await isPaneSession($))) {
    return null
  }
  // Why each turn: another pane may take the lead, and `game lead` marks this one mid-turn.
  if (isTurnStart) {
    runtime.role = (await isLeadStarted($).catch(() => false)) ? 'lead' : 'other'
  }
  return runtime.role === 'lead' ? 'lead' : null
}

/** The steward has a base pick and steers this session's main loop. */
export const isSteering = (): boolean =>
  runtime.base !== null && (runtime.role === 'member' || runtime.role === 'lead')

const recordOf = (): StewardRecord => ({
  version: 1,
  phase: runtime.track.phase,
  pick: runtime.pick,
  planState: runtime.planState,
  planSource: runtime.planSource,
  standDown: runtime.standDown,
  stepsSeen: runtime.stepsSeen,
  decisions: runtime.decisions,
  ticket: runtime.ticket,
  pins: runtime.pins
})

export async function saveRecord($: EngineInterface): Promise<void> {
  const [session, held] = await Promise.all([$.session.id(), $.store.get(STEWARD_STORE_KEY)]).catch(
    () => []
  )
  if (session !== undefined) {
    const sessions = stewardSessionsWith(held, session, recordOf())
    await $.store.set(STEWARD_STORE_KEY, sessions).catch(() => undefined)
  }
}

export async function note($: EngineInterface, entry: Omit<StewardDecision, 'at'>): Promise<void> {
  const [rows, baseline] = [runtime.usage, runtime.base?.model]
  runtime.usage = []
  const usage =
    rows.length > 0 && baseline !== undefined
      ? { usage: { login: runtime.env.login, baseline, rows } }
      : {}
  const at = await $.clock.now()
  runtime.decisions = stewardLogWith(runtime.decisions, { at, ...entry, ...usage })
  await saveRecord($)
}

// Why compacted over cold: a compaction is the planned switch point, not a cache that timed out.
export const cacheNoteOf = (state: CacheState, gate: CacheGate): StewardCacheNote => ({
  warm: state.warm,
  known: state.known,
  ttl: state.ttl,
  contextTokens: state.contextTokens,
  why: gate.why === 'cold' && runtime.cache.isCompacted ? 'compacted' : gate.why,
  extraUsd: gate.cost?.extraUsd ?? null,
  breakEven: gate.cost?.breakEven ?? null,
  savingUsd: gate.cost?.savingUsd ?? null
})

/** The main-loop requests `phase` is still expected to take, from its typical length. */
export const remainingTurnsOf = (phase: StewardPhase): number =>
  Math.max(0, STEWARD_PHASE_TURNS[phase] - (runtime.stepsSeen - runtime.phaseRun.from))

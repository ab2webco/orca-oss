import type { GameLocale } from './game-strings'

// The context steward's rules (ORCA-1714, ORCA-1768): Haiku decides at each key moment whether a
// session's main conversation compacts now or waits; the only fixed number that compacts is a safety
// ceiling far under the window, for when Haiku fails, is off or is over budget. Pure, so specs pin them.

export type ContextStewardMode = 'off' | 'measure' | 'active'
export type ContextJudgeMode = 'haiku' | 'off'
export type ContextStewardConfig = {
  mode: ContextStewardMode
  /** Who decides at a moment: Haiku, or nobody (only the ceiling compacts). */
  judge: ContextJudgeMode
  /** Past this any main turn end compacts, Haiku or not. */
  ceilingTokens: number
  /** Below this a compaction cannot pay for its own summary, so Haiku is not asked. */
  floorTokens: number
}

export const CONTEXT_STEWARD_DEFAULT: ContextStewardConfig = {
  mode: 'active',
  judge: 'haiku',
  ceilingTokens: 250_000,
  floorTokens: 60_000
}
/** The ceiling never sits past this share of the compaction window, whatever the account set. */
export const CONTEXT_CEILING_SHARE = 0.8
const CEILING_K = { min: 40, max: 900 }
const FLOOR_K = { min: 20, max: 400 }

const MODES: readonly ContextStewardMode[] = ['off', 'measure', 'active']
const JUDGES: readonly ContextJudgeMode[] = ['haiku', 'off']

const kOption = (raw: unknown, range: { min: number; max: number }, fallback: number): number => {
  const value = Number(raw)
  return Number.isFinite(value) && value >= range.min && value <= range.max
    ? Math.round(value) * 1000
    : fallback
}

/** The plugin's userConfig values, stored per account in its Claude settings; bad values fall back. */
export function contextStewardConfigOf(
  options: Readonly<Record<string, unknown>>
): ContextStewardConfig {
  const d = CONTEXT_STEWARD_DEFAULT
  const ceilingTokens = kOption(options.contextCeilingK, CEILING_K, d.ceilingTokens)
  const floorTokens = Math.min(
    kOption(options.contextFloorK, FLOOR_K, d.floorTokens),
    ceilingTokens
  )
  return {
    mode: MODES.find((one) => one === options.contextSteward) ?? d.mode,
    judge: JUDGES.find((one) => one === options.contextJudge) ?? d.judge,
    ceilingTokens,
    floorTokens
  }
}

/** The ceiling in force: the account's, kept under the window Claude compacts against. */
export const ceilingOf = (config: ContextStewardConfig, window: number): number =>
  window > 0
    ? Math.min(config.ceilingTokens, Math.round(window * CONTEXT_CEILING_SHARE))
    : config.ceilingTokens

/** Whose conversation the steward judges: a member, the lead, or any other Orca-launched pane. */
export type ContextRole = 'member' | 'lead' | 'pane'

export type ContextBoundary =
  | 'worker-done'
  | 'merge-ready'
  | 'pr-opened'
  | 'pr-merged'
  | 'member-settled'
  | 'lead-idle'

/**
 * When Haiku is asked: a task closed, the work changed phase, the cache lapsed while the session
 * sat idle, or a turn is about to start on a cold cache. `ceiling` is no moment Haiku hears.
 */
export type ContextMoment = 'task-boundary' | 'phase-change' | 'idle' | 'cold-cache'
export type ContextWhy = ContextMoment | 'ceiling'

const WORKER_DONE = /\borca\b.*\borchestration\s+send\b.*--type[=\s]+['"]?worker_done\b/s
const MERGE_READY = /\borca\b.*\borchestration\s+send\b.*--type[=\s]+['"]?merge_ready\b/s
const PR_OPENED = /\bgh\s+pr\s+create\b/
const GH_PR_MERGED = /\bgh\s+pr\s+merge\b/
const PR_MERGED = /\b(?:gh\s+pr\s+merge|game\s+(?:merge|queue))\b/
// Why no CLI name: the lead may run `orca`, `orca-dev` or a quoted absolute path.
const MEMBER_SETTLED = /\bgame\s+(?:stop|drop)\b/

/**
 * A main-loop Bash call that closes a task. A member: it reported done, a PR ready, or opened its
 * PR. The lead: it merged or queued a PR, or stopped or dropped a member. Another pane: it opened
 * or merged a PR.
 */
export function contextBoundaryOf(
  call: { tool: string; command?: string; isError: boolean },
  role: ContextRole = 'member'
): ContextBoundary | null {
  if (call.tool !== 'Bash' || call.isError || call.command === undefined) {
    return null
  }
  const command = call.command
  if (role === 'lead') {
    return PR_MERGED.test(command)
      ? 'pr-merged'
      : MEMBER_SETTLED.test(command)
        ? 'member-settled'
        : null
  }
  if (role === 'pane') {
    return PR_OPENED.test(command) ? 'pr-opened' : GH_PR_MERGED.test(command) ? 'pr-merged' : null
  }
  return WORKER_DONE.test(command)
    ? 'worker-done'
    : MERGE_READY.test(command)
      ? 'merge-ready'
      : PR_OPENED.test(command)
        ? 'pr-opened'
        : null
}

/** The lead's idle turn end asks again only once its context grew this much since the last ask. */
export const LEAD_IDLE_REGROWTH = 0.15

/**
 * The moment a main turn's end is, if any: a closed task first; for the lead, a turn that ends idle
 * on its watch, once its context has grown since the last such ask; then a change of phase.
 */
export function contextMomentOf(input: {
  role: ContextRole
  boundary: ContextBoundary | null
  tokens: number
  phase: string | null
  lastPhase: string | null
  isLeadWatching: boolean
  leadIdleAskedAt: number | null
}): { moment: ContextMoment; boundary: ContextBoundary | null } | null {
  if (input.boundary !== null) {
    return { moment: 'task-boundary', boundary: input.boundary }
  }
  const isRegrown =
    input.leadIdleAskedAt === null ||
    input.tokens >= input.leadIdleAskedAt * (1 + LEAD_IDLE_REGROWTH)
  if (input.role === 'lead' && input.isLeadWatching && isRegrown) {
    return { moment: 'task-boundary', boundary: 'lead-idle' }
  }
  const isPhaseChange =
    input.phase !== null && input.lastPhase !== null && input.phase !== input.lastPhase
  return isPhaseChange ? { moment: 'phase-change', boundary: null } : null
}

export type ContextMove =
  | { act: 'none' }
  | { act: 'ceiling' }
  | { act: 'ask'; moment: ContextMoment }

/**
 * What a moment does: past the ceiling compact without asking; at a moment past the floor, ask
 * Haiku while the judge is on and within budget; otherwise nothing. Never below the floor, so a
 * small conversation never pays a summary it cannot earn back.
 */
export function contextMoveOf(input: {
  config: ContextStewardConfig
  tokens: number | null
  window: number
  moment: ContextMoment | null
  isJudgeAllowed: boolean
}): ContextMove {
  const { config, tokens, window, moment } = input
  if (config.mode === 'off' || tokens === null) {
    return { act: 'none' }
  }
  if (tokens >= ceilingOf(config, window)) {
    return { act: 'ceiling' }
  }
  if (
    moment === null ||
    tokens < config.floorTokens ||
    config.judge === 'off' ||
    !input.isJudgeAllowed
  ) {
    return { act: 'none' }
  }
  return { act: 'ask', moment }
}

/** What the summary must keep so the member carries on, and can still report, after it. */
export const CONTEXT_COMPACT_INSTRUCTIONS = [
  'This is an Orca member session compacted by its context steward. Keep, verbatim where they are ids,',
  'paths or commands: the ticket id and title; the brief or task file path; the task id, dispatch',
  "id, the member's terminal handle and every `orca orchestration` command the brief gave, with its",
  'flags; the branch and worktree; every commit (sha and subject); every PR (number, URL, head sha,',
  'CI state) and which report (merge_ready, worker_done) was already sent for it; the decisions',
  'made and why; the acceptance criteria and which are verified at which level; what is left to do',
  'next. Drop file contents and tool output the member can read again.'
].join(' ')

/** What the lead's summary must keep so it goes on leading the Run it led before. */
export const LEAD_COMPACT_INSTRUCTIONS = [
  'This is the Orca lead session, compacted by its context steward; it stays the lead and keeps',
  'coordinating. Keep, verbatim where they are ids, paths or commands: that this session ran',
  '`orca game lead` and follows the rules it printed; the lead watch it runs (its command and',
  'task id) so it is not started twice; every member in flight with its ticket, task id, dispatch',
  'id, terminal handle, branch, PR (number, head sha, CI state) and its last report; every owner',
  'question id (oq_) with its answer or that it is pending; the handoff file path if one was',
  'written; the decisions made and why; what the person asked for and what is left. Drop file',
  'contents, diffs and tool output the lead can read again.'
].join(' ')

/** What a plain pane's summary must keep so the person's work carries on. */
export const PANE_COMPACT_INSTRUCTIONS = [
  'This session was compacted by its context steward. Keep, verbatim where they are ids, paths or',
  'commands: what the person asked for, the branch and worktree, every commit (sha and subject) and',
  'PR (number, URL, CI state), the decisions made and why, and what is left. Drop file contents and',
  'tool output that can be read again.'
].join(' ')

/** The role's own instructions, then the focus Haiku named for this moment. */
export const compactInstructionsOf = (role: ContextRole, focus?: string): string => {
  const base =
    role === 'lead'
      ? LEAD_COMPACT_INSTRUCTIONS
      : role === 'pane'
        ? PANE_COMPACT_INSTRUCTIONS
        : CONTEXT_COMPACT_INSTRUCTIONS
  return focus === undefined || focus === '' ? base : `${base} Focus: ${focus}`
}

const WHY_WORDS: Readonly<Record<GameLocale, Record<ContextWhy, string>>> = {
  en: {
    'task-boundary': 'task closed',
    'phase-change': 'phase changed',
    idle: 'idle, cache lapsed',
    'cold-cache': 'cache cold',
    ceiling: 'safety ceiling'
  },
  es: {
    'task-boundary': 'tarea cerrada',
    'phase-change': 'cambio de fase',
    idle: 'inactiva, caché vencida',
    'cold-cache': 'caché fría',
    ceiling: 'techo de seguridad'
  }
}
const WORDS: Readonly<
  Record<GameLocale, { measure: string; failed: string; wait: string; next: string }>
> = {
  en: {
    measure: 'measure mode: would compact',
    failed: 'compaction did not run',
    wait: 'Haiku: wait',
    next: 'ceiling'
  },
  es: {
    measure: 'modo medición: compactaría',
    failed: 'la compactación no se hizo',
    wait: 'Haiku: esperar',
    next: 'techo'
  }
}

const kOf = (tokens: number): string => `${Math.round(tokens / 1000)}k`

export type ContextOutcome =
  | { kind: 'compacted'; before: number; after: number | null }
  | { kind: 'measured'; before: number }
  | { kind: 'failed'; before: number; reason: string }
  | { kind: 'waited'; before: number; ceiling: number }

/**
 * The status line: "context 140k → 12k (task closed: PR open, nothing left to read)", or for a
 * wait "context 140k (task closed; Haiku: wait: still fixing the test; ceiling 250k)".
 */
export function contextStatusOf(
  outcome: ContextOutcome,
  why: ContextWhy,
  locale: GameLocale,
  said?: string
): string {
  const words = WORDS[locale]
  const reason = WHY_WORDS[locale][why] + (said ? `: ${said}` : '')
  const before = kOf(outcome.before)
  if (outcome.kind === 'compacted') {
    const after = outcome.after === null ? '?' : kOf(outcome.after)
    return `context ${before} → ${after} (${reason})`.slice(0, 200)
  }
  if (outcome.kind === 'waited') {
    const wait = `${words.wait}${said ? `: ${said}` : ''}`
    const moment = WHY_WORDS[locale][why]
    return `context ${before} (${moment}; ${wait}; ${words.next} ${kOf(outcome.ceiling)})`.slice(
      0,
      200
    )
  }
  if (outcome.kind === 'measured') {
    return `context ${before} (${reason}; ${words.measure})`.slice(0, 200)
  }
  return `context ${before} (${reason}; ${words.failed}: ${outcome.reason})`.slice(0, 200)
}

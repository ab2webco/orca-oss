import type { GameLocale } from './game-strings'

// The context steward's rules (ORCA-1714): when a member's main conversation is compacted at a task
// boundary instead of running on to Claude's late auto-compact. Pure, so specs pin them.

export type ContextStewardMode = 'off' | 'measure' | 'active'
export type ContextStewardConfig = {
  mode: ContextStewardMode
  /** Context tokens past which a closed task compacts. */
  thresholdTokens: number
}

export const CONTEXT_STEWARD_DEFAULT: ContextStewardConfig = {
  mode: 'active',
  thresholdTokens: 120_000
}
/** The share of the window past which a turn's end compacts even mid-task. */
export const CONTEXT_HARD_LIMIT = 0.8
const THRESHOLD_MIN_K = 40
const THRESHOLD_MAX_K = 900

const MODES: readonly ContextStewardMode[] = ['off', 'measure', 'active']

/** The plugin's userConfig values, stored per account in its Claude settings; bad values fall back. */
export function contextStewardConfigOf(
  options: Readonly<Record<string, unknown>>
): ContextStewardConfig {
  const mode = MODES.find((one) => one === options.contextSteward) ?? CONTEXT_STEWARD_DEFAULT.mode
  const raw = Number(options.contextThresholdK)
  const thresholdTokens =
    Number.isFinite(raw) && raw >= THRESHOLD_MIN_K && raw <= THRESHOLD_MAX_K
      ? Math.round(raw) * 1000
      : CONTEXT_STEWARD_DEFAULT.thresholdTokens
  return { mode, thresholdTokens }
}

/** Whose conversation the steward judges: a member, the lead, or any other Orca-launched pane. */
export type ContextRole = 'member' | 'lead' | 'pane'

export type ContextBoundary =
  | 'worker-done'
  | 'merge-ready'
  | 'pr-opened'
  | 'pr-merged'
  | 'member-settled'
/** The lead's task boundary counts past this share of its window, so it spends compactionLimit slowly. */
export const LEAD_THRESHOLD_SHARE = 0.5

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

export type ContextMove =
  | { act: 'none' }
  | {
      act: 'compact' | 'measure'
      why: 'task-closed' | 'hard-limit'
      boundary: ContextBoundary | null
    }

/** Past this a closed task compacts: the account's threshold, or half the window for the lead. */
export const thresholdOf = (
  config: ContextStewardConfig,
  role: ContextRole,
  window: number
): number =>
  role === 'lead' && window > 0
    ? Math.max(config.thresholdTokens, Math.round(window * LEAD_THRESHOLD_SHARE))
    : config.thresholdTokens

/**
 * At a main turn's end: compact when a task closed and the context is past the threshold, or at
 * any turn end past the hard limit; in measure mode say so without compacting. Never mid-task below
 * the hard limit, so a session is never compacted while it still needs what it read.
 */
export function contextMoveOf(input: {
  config: ContextStewardConfig
  tokens: number | null
  window: number
  boundary: ContextBoundary | null
  role?: ContextRole
}): ContextMove {
  const { config, tokens, window, boundary } = input
  if (config.mode === 'off' || tokens === null) {
    return { act: 'none' }
  }
  const act = config.mode === 'active' ? 'compact' : 'measure'
  if (window > 0 && tokens >= window * CONTEXT_HARD_LIMIT) {
    return { act, why: 'hard-limit', boundary }
  }
  if (boundary !== null && tokens >= thresholdOf(config, input.role ?? 'member', window)) {
    return { act, why: 'task-closed', boundary }
  }
  return { act: 'none' }
}

/** What the summary must keep so the member carries on, and can still report, after it. */
export const CONTEXT_COMPACT_INSTRUCTIONS = [
  'This is an Orca member session compacted at a task boundary. Keep, verbatim where they are ids,',
  'paths or commands: the ticket id and title; the brief or task file path; the task id, dispatch',
  "id, the member's terminal handle and every `orca orchestration` command the brief gave, with its",
  'flags; the branch and worktree; every commit (sha and subject); every PR (number, URL, head sha,',
  'CI state) and which report (merge_ready, worker_done) was already sent for it; the decisions',
  'made and why; the acceptance criteria and which are verified at which level; what is left to do',
  'next. Drop file contents and tool output the member can read again.'
].join(' ')

/** What the lead's summary must keep so it goes on leading the Run it led before. */
export const LEAD_COMPACT_INSTRUCTIONS = [
  'This is the Orca lead session, compacted at a task boundary; it stays the lead and keeps',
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
  'This session was compacted at a task boundary (a PR opened or merged). Keep, verbatim where',
  'they are ids, paths or commands: what the person asked for, the branch and worktree, every',
  'commit (sha and subject) and PR (number, URL, CI state), the decisions made and why, and what',
  'is left. Drop file contents and tool output that can be read again.'
].join(' ')

export const compactInstructionsOf = (role: ContextRole): string =>
  role === 'lead'
    ? LEAD_COMPACT_INSTRUCTIONS
    : role === 'pane'
      ? PANE_COMPACT_INSTRUCTIONS
      : CONTEXT_COMPACT_INSTRUCTIONS

const WHY_WORDS: Readonly<Record<GameLocale, Record<'task-closed' | 'hard-limit', string>>> = {
  en: { 'task-closed': 'task closed', 'hard-limit': 'context past 80%' },
  es: { 'task-closed': 'tarea cerrada', 'hard-limit': 'contexto sobre el 80%' }
}
const MEASURE_WORDS: Readonly<Record<GameLocale, string>> = {
  en: 'measure mode: would compact',
  es: 'modo medición: compactaría'
}
const FAILED_WORDS: Readonly<Record<GameLocale, string>> = {
  en: 'compaction did not run',
  es: 'la compactación no se hizo'
}

const kOf = (tokens: number): string => `${Math.round(tokens / 1000)}k`

export type ContextOutcome =
  | { kind: 'compacted'; before: number; after: number | null }
  | { kind: 'measured'; before: number }
  | { kind: 'failed'; before: number; reason: string }

/** The status line, as the advisor's context steward drew it: "context 140k → 12k (task closed)". */
export function contextStatusOf(
  outcome: ContextOutcome,
  why: 'task-closed' | 'hard-limit',
  locale: GameLocale
): string {
  const reason = WHY_WORDS[locale][why]
  const before = kOf(outcome.before)
  if (outcome.kind === 'compacted') {
    const after = outcome.after === null ? '?' : kOf(outcome.after)
    return `context ${before} → ${after} (${reason})`
  }
  if (outcome.kind === 'measured') {
    return `context ${before} (${reason}; ${MEASURE_WORDS[locale]})`
  }
  return `context ${before} (${reason}; ${FAILED_WORDS[locale]}: ${outcome.reason})`.slice(0, 200)
}

// Why: Claude Code (>=2.1.80) pipes `rate_limits` to the statusLine command on every
// turn — piggybacked on Messages API responses, so reading it costs no usage-endpoint
// budget (the endpoint 429s under Orca's polling; see rate-limits/service.ts).

export const CLAUDE_STATUSLINE_PATHNAME = '/statusline/claude'

// Why: the statusline ticks ~3x/sec while streaming and the service drops same-value posts
// inside LIVE_CLAUDE_INGEST_DEDUPE_MS (30s) anyway; a per-pane client floor below that bound
// keeps the usage bar live while capping curl spawns at one per pane per interval.
export const CLAUDE_STATUSLINE_MIN_POST_INTERVAL_SECONDS = 15

export type ClaudeStatusLineWindow = {
  used_percentage?: number
  /** OAuth-usage-shaped sibling field (0-100); accepted so a CLI schema drift degrades instead of going dark. */
  utilization?: number
  /** Unix epoch seconds when the window resets, if known; tolerates an ISO/date string if the schema drifts. */
  resets_at?: number | string
}

export type ClaudeStatusLineRateLimits = {
  /** CLAUDE_CONFIG_DIR of the reporting session; null for system-default sessions. */
  configDir: string | null
  fiveHour: ClaudeStatusLineWindow | null
  sevenDay: ClaudeStatusLineWindow | null
  /** Active model label the session reported (e.g. "Opus 4.8"); null/absent when the CLI omitted it. */
  model?: string | null
  /** Reasoning effort the session runs at (`effort.level`, e.g. "high"); null/absent when the CLI omitted it. */
  effort?: string | null
  /** Whether fast mode is on (`fast_mode`); absent when the CLI omitted it. */
  fastMode?: boolean
  /** ORCA_PANE_KEY of the reporting pane; null/absent when the script sent none. */
  paneKey?: string | null
  /** Share (0-100) of the context window the session's last request filled; absent when the CLI omitted it. */
  contextPercent?: number
}

function finiteNumber(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) ? value : undefined
}

function parseWindow(value: unknown): ClaudeStatusLineWindow | null {
  if (typeof value !== 'object' || value === null) {
    return null
  }
  const raw = value as { used_percentage?: unknown; utilization?: unknown; resets_at?: unknown }
  const usedPercentage = finiteNumber(raw.used_percentage)
  // Why: mirror mapClaudeUsageWindow's OAuth-shape tolerance (utilization, 0-100) so a statusline field rename degrades instead of silently darkening the feed.
  const utilization = usedPercentage === undefined ? finiteNumber(raw.utilization) : undefined
  if (usedPercentage === undefined && utilization === undefined) {
    return null
  }
  // Why: resets_at is epoch seconds today, but pass a string/ISO value through so schema drift degrades to a parseable timestamp (see parseClaudeUsageResetTimestamp) instead of silently dropping it.
  const resetsAt =
    typeof raw.resets_at === 'number' && Number.isFinite(raw.resets_at)
      ? raw.resets_at
      : typeof raw.resets_at === 'string' && raw.resets_at.trim()
        ? raw.resets_at
        : undefined
  return {
    ...(usedPercentage !== undefined ? { used_percentage: usedPercentage } : {}),
    ...(utilization !== undefined ? { utilization } : {}),
    resets_at: resetsAt
  }
}

/**
 * Parses the form-encoded body posted by the managed Claude statusline script.
 * Returns null when the payload carries neither usable rate-limit windows nor a model.
 */
export function parseClaudeStatusLineBody(body: unknown): ClaudeStatusLineRateLimits | null {
  if (typeof body !== 'object' || body === null) {
    return null
  }
  const fields = body as { payload?: unknown; configDir?: unknown; paneKey?: unknown }
  if (typeof fields.payload !== 'string' || !fields.payload) {
    return null
  }
  let payload: unknown
  try {
    payload = JSON.parse(fields.payload)
  } catch {
    return null
  }
  if (typeof payload !== 'object' || payload === null) {
    return null
  }
  const rawLimits = (payload as { rate_limits?: unknown }).rate_limits
  const rateLimits = typeof rawLimits === 'object' && rawLimits !== null ? rawLimits : {}
  const fiveHour = parseWindow((rateLimits as { five_hour?: unknown }).five_hour)
  const sevenDay = parseWindow((rateLimits as { seven_day?: unknown }).seven_day)
  // Why: before its first API reply a session has no windows yet but already names its model,
  // which the chat needs at once (ORCA-1721); callers route a window-less line to the chat only.
  if (!fiveHour && !sevenDay && !parseModelLabel(payload)) {
    return null
  }
  const configDir = typeof fields.configDir === 'string' ? fields.configDir.trim() : ''
  const paneKey = typeof fields.paneKey === 'string' ? fields.paneKey.trim() : ''
  const contextWindow = (payload as { context_window?: unknown }).context_window
  const contextPercent =
    typeof contextWindow === 'object' && contextWindow !== null
      ? finiteNumber((contextWindow as { used_percentage?: unknown }).used_percentage)
      : undefined
  return {
    configDir: configDir || null,
    fiveHour,
    sevenDay,
    model: parseModelLabel(payload),
    effort: parseEffortLevel(payload),
    ...(typeof (payload as { fast_mode?: unknown }).fast_mode === 'boolean'
      ? { fastMode: (payload as { fast_mode: boolean }).fast_mode }
      : {}),
    paneKey: paneKey || null,
    ...(contextPercent !== undefined ? { contextPercent } : {})
  }
}

/** Reads the active model label the CLI ships alongside rate_limits (`model.display_name`, else `model.id`). */
function parseModelLabel(payload: object): string | null {
  const model = (payload as { model?: unknown }).model
  if (typeof model !== 'object' || model === null) {
    return null
  }
  const raw = model as { display_name?: unknown; id?: unknown }
  const displayName = typeof raw.display_name === 'string' ? raw.display_name.trim() : ''
  if (displayName) {
    return displayName
  }
  const id = typeof raw.id === 'string' ? raw.id.trim() : ''
  return id || null
}

function parseEffortLevel(payload: object): string | null {
  const effort = (payload as { effort?: unknown }).effort
  if (typeof effort !== 'object' || effort === null) {
    return null
  }
  const level = (effort as { level?: unknown }).level
  return typeof level === 'string' && level.trim() ? level.trim() : null
}

/** True for a line that carries no usage window: only the chat may use it, never quota paths. */
export function isWindowlessClaudeStatusLine(event: ClaudeStatusLineRateLimits): boolean {
  return !event.fiveHour && !event.sevenDay
}

// The PreCompact gate's bands (ORCA-1030, ORCA-1753), shared by its POSIX and Windows scripts.
// Both derive them from the session's effective auto-compact window W, the one Claude Code itself
// compacts against, so a seeded 400k window compacts near 367k and never runs on to the model's 1M.

// Why: Claude Code's effective window keeps min(max output, 20k) of the window back.
export const OUTPUT_RESERVE = 20_000
// Why: Claude Code 2.1.347 asks to auto-compact 13k below its effective window.
export const AUTOCOMPACT_BUFFER = 13_000
// Why: the summary request's own prompt plus its up to 20k summary output.
const SUMMARY_ROOM = 30_000
// Why: one large turn (a big tool result) may land after the last hold.
const LARGE_TURN = 100_000
/** Claude Code refuses a configured window below this and uses the next source instead. */
export const MIN_CONFIGURED_WINDOW = 100_000
export const NATIVE_MODEL_WINDOW = 1_000_000
// Why: the models Claude Code 2.1.325 gives a native 1M window; any other model is unknown and allowed.
export const ONE_MILLION_MODEL = '^claude-(opus-4-[78]|opus-5|sonnet-5|haiku-5-5|fable-5|mythos-5)'
/** Past this the model's own window has no room left for the summary and one large turn. */
export const NATIVE_CEILING = NATIVE_MODEL_WINDOW - OUTPUT_RESERVE - SUMMARY_ROOM - LARGE_TURN

/**
 * The gate's bands for a session whose effective auto-compact window is `window`:
 *   context < due              → hold (Claude asked before its own threshold by our reading)
 *   due ≤ context < ceiling    → allow only while the prompt cache is warm
 *   context ≥ ceiling          → allow
 * The due point is where Claude Code asks. The ceiling is the window's own end, so a cold cache
 * defers at most that narrow band, never past the window, nor past the model's native room.
 */
export function preCompactGateBandsOf(window: number): { due: number; ceiling: number } {
  return {
    due: window - OUTPUT_RESERVE - AUTOCOMPACT_BUFFER,
    ceiling: Math.min(window - OUTPUT_RESERVE, NATIVE_CEILING)
  }
}

export const TAIL_BYTES = 256 * 1024
export const TTL_5M = 5 * 60
export const TTL_1H = 60 * 60
// Why: the login decides the TTL a write gets before one names it. The spec pins this to
// steward-cache's cacheEnvOf, which the CLI project cannot import (its rootDir is src).
export const SHORT_TTL_LOGIN_ENV = [
  'CLAUDE_CODE_USE_BEDROCK',
  'CLAUDE_CODE_USE_VERTEX',
  'CLAUDE_CODE_DISABLE_EXPERIMENTAL_BETAS',
  'ANTHROPIC_API_KEY'
]

/** Claude Code's managed settings files, read first: they beat every other source. */
export const POSIX_MANAGED_SETTINGS = [
  '/Library/Application Support/ClaudeCode/managed-settings.json',
  '/etc/claude-code/managed-settings.json'
]
export const WINDOWS_MANAGED_SETTINGS = 'C:\\Program Files\\ClaudeCode\\managed-settings.json'

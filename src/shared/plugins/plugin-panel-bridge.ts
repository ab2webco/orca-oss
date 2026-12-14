import { z } from 'zod'
import { isPluginPanelAction } from './plugin-host-api'

/**
 * postMessage protocol between a sandboxed plugin panel iframe and the host
 * renderer, plus the action call shape relayed to main. The frame has an
 * opaque origin (sandbox="allow-scripts"), so neither side can use origins
 * for trust: the host verifies the sending window's identity and re-validates
 * every payload here; main re-checks capabilities before executing.
 *
 * Param/result schemas come from the host API v0 spec table — the panel
 * bridge is a transport, not a second contract.
 */

export const PANEL_ACTION_REQUEST_TYPE = 'orca-panel-action'
export const PANEL_ACTION_RESULT_TYPE = 'orca-panel-action-result'
export const PANEL_PING_TYPE = 'orca-panel-ping'
export const PANEL_PONG_TYPE = 'orca-panel-pong'
export const PANEL_CONTENT_HEIGHT_TYPE = 'orca-panel-content-height'
export const PLUGIN_PANEL_FRAME_NAME_PREFIX = 'orca-plugin-panel:'

/** Per-plugin bridge budgets, enforced host-side. */
export const PANEL_MESSAGE_MAX_BYTES = 64 * 1024
export const PANEL_MESSAGE_RATE_LIMIT = { maxMessages: 30, perMs: 10_000 }

/** Size cap for the reserved liveness lane. Deliberately size-only: any
 *  per-window count on this lane can be spent by the panel's own pongs and
 *  would drop the next genuine reply, which is the starvation this reserved
 *  lane exists to prevent. Aggregate cost stays bounded because pongs are also
 *  charged to the data budget and cost O(1) plus a walk capped here. */
export const PANEL_CONTROL_MESSAGE_MAX_BYTES = 1024

/** Watchdog cadence: a panel that misses a pong deadline is demoted to an
 *  errored badge. Busy-loop detection is valid only while the runtime frame-
 *  process gate confirms the sandbox stays outside the host renderer. */
export const PANEL_WATCHDOG_PING_INTERVAL_MS = 10_000
export const PANEL_WATCHDOG_PONG_TIMEOUT_MS = 5_000

/** Bounds for a panel-reported content height, in CSS pixels.
 *
 *  The frame is sandboxed without `allow-same-origin`, so the host can never
 *  read `contentDocument` nor observe the document from outside: the height
 *  only ever arrives as a number the panel chose, which makes it untrusted
 *  input like every other frame on this bridge. The floor keeps an empty or
 *  still-booting document from collapsing to a hairline. The ceiling is the
 *  whole reason a cap exists: the host allocates a real compositor layer for
 *  whatever height it is given, so a buggy loop asking for 2,000,000px would
 *  take the window down. 8,000px is about eight full-height settings screens
 *  — past that the panel is broken or hostile, and clamping there degrades to
 *  today's behaviour (the panel scrolls inside its own frame) instead of
 *  hanging the app. `INITIAL` is what the frame is given before its first
 *  report lands.
 */
export const PANEL_CONTENT_HEIGHT_MIN_PX = 48
export const PANEL_CONTENT_HEIGHT_MAX_PX = 8_000
export const PANEL_CONTENT_HEIGHT_INITIAL_PX = 320

/** Bridge-level action: the panel asks the host that owns its chrome to close
 *  it. Not a host API method — it needs no capability (an unknown capability
 *  kind fails manifest validation on older Orca) and workers have no page. */
export const PANEL_CLOSE_ACTION = 'panel.close'
export const panelCloseParamsSchema = z.object({}).strict().optional()

/** Bridge-level action: the panel runs one of its own plugin's worker commands,
 *  as the palette would, so a button can start a stopped worker. Needs no
 *  capability: the plugin was already approved with that command. */
export const PANEL_RUN_COMMAND_ACTION = 'panel.runCommand'
export const panelRunCommandParamsSchema = z.object({ commandId: z.string().min(1) }).strict()

export function isPanelBridgeAction(action: string): boolean {
  return (
    isPluginPanelAction(action) ||
    action === PANEL_CLOSE_ACTION ||
    action === PANEL_RUN_COMMAND_ACTION
  )
}

export const panelActionRequestSchema = z.object({
  type: z.literal(PANEL_ACTION_REQUEST_TYPE),
  /** Plugin-chosen correlation id echoed back on the result message. */
  requestId: z.string().min(1).max(128),
  action: z.string().min(1).refine(isPanelBridgeAction, 'not a panel-callable action'),
  params: z.unknown().optional()
})

export type PluginPanelActionRequest = z.infer<typeof panelActionRequestSchema>

export const panelPongSchema = z.object({
  type: z.literal(PANEL_PONG_TYPE),
  pingId: z.number().int().nonnegative()
})

/** `panel_forbidden` is ours and the only one plugins see; `not_permitted` is upstream's name for it,
 *  accepted so upstream's typed code reads ours, and renamed before it reaches a plugin. */
export type PluginPanelActionErrorCode =
  | 'invalid_request'
  | 'unknown_method'
  | 'capability_denied'
  | 'consent_required'
  | 'panel_forbidden'
  | 'not_permitted'
  | 'invalid_params'
  | 'rate_limited'
  | 'unavailable'
  | 'action_failed'

/** The codes a plugin can receive: the documented panel-bridge set. */
export type PluginFacingPanelErrorCode = Exclude<PluginPanelActionErrorCode, 'not_permitted'>

/** A sandboxed panel's refusal reaches a plugin as `panel_forbidden`, whichever name the host used. */
export function pluginFacingPanelErrorCode(
  code: PluginPanelActionErrorCode
): PluginFacingPanelErrorCode {
  return code === 'not_permitted' ? 'panel_forbidden' : code
}

/** The renderer's view: upstream's typed plugin API knows the refusal only as `not_permitted`. */
export type RendererPanelActionOutcome =
  | { ok: true; value: unknown }
  | { ok: false; code: Exclude<PluginPanelActionErrorCode, 'panel_forbidden'>; error: string }

export function rendererPanelActionOutcome(
  outcome: PluginPanelActionOutcome
): RendererPanelActionOutcome {
  return outcome.ok || outcome.code !== 'panel_forbidden'
    ? (outcome as RendererPanelActionOutcome)
    : { ok: false, code: 'not_permitted', error: outcome.error }
}

/** Result message posted back into the panel iframe. */
export type PluginPanelActionResultMessage = {
  type: typeof PANEL_ACTION_RESULT_TYPE
  requestId: string
  ok: boolean
  value?: unknown
  errorCode?: PluginFacingPanelErrorCode
  error?: string
}

/** Outcome of executing a panel action in main (wire shape of
 *  `plugins:panelAction` / `plugins.panelAction`). */
export type PluginPanelActionOutcome =
  | { ok: true; value: unknown }
  | { ok: false; code: PluginPanelActionErrorCode; error: string }

export const panelSessionTokenSchema = z.string().min(32).max(128)

/** Call shape relayed by a trusted panel host. The opaque session is issued
 *  while loading one approved panel, so the caller never supplies identity. */
export const panelActionCallSchema = z
  .object({
    sessionToken: panelSessionTokenSchema,
    action: z.string().min(1),
    params: z.unknown().optional()
  })
  .strict()

export type PluginPanelActionCall = z.infer<typeof panelActionCallSchema>

export type PluginPanelEntry = {
  html: string
  sessionToken: string
}

export type PanelActionRequestParseResult =
  | { ok: true; request: PluginPanelActionRequest }
  | { ok: false; requestId: string | null; error: string }

/** Validates a raw `message` event payload from the panel iframe. On failure
 *  still surfaces a best-effort requestId so the host can answer with an
 *  error instead of silently dropping the request. */
export function parsePanelActionRequest(data: unknown): PanelActionRequestParseResult {
  const parsed = panelActionRequestSchema.safeParse(data)
  if (parsed.success) {
    return { ok: true, request: parsed.data }
  }
  let requestId: string | null = null
  if (typeof data === 'object' && data !== null && 'requestId' in data) {
    const raw = (data as { requestId?: unknown }).requestId
    if (typeof raw === 'string' && raw.length > 0 && raw.length <= 128) {
      requestId = raw
    }
  }
  const issue = parsed.error.issues[0]
  const path = issue?.path.join('.') || '(root)'
  return {
    ok: false,
    requestId,
    error: `${path}: ${issue?.message ?? 'invalid panel action request'}`
  }
}

/** True when `data` even looks like a bridge request (right `type`). Used to
 *  ignore unrelated window messages without replying to them. */
export function looksLikePanelActionRequest(data: unknown): boolean {
  return (
    typeof data === 'object' &&
    data !== null &&
    (data as { type?: unknown }).type === PANEL_ACTION_REQUEST_TYPE
  )
}

/** Reads a valid pong's pingId, or null. Hand-rolled rather than
 *  `panelPongSchema.safeParse` because a rejected parse allocates an issue
 *  list, which is ~90x the accepted-path cost — free CPU for a panel spamming
 *  near-miss pongs. The schema stays the contract; this mirrors it exactly. */
export function readPanelPongId(data: unknown): number | null {
  if (typeof data !== 'object' || data === null) {
    return null
  }
  const frame = data as { type?: unknown; pingId?: unknown }
  if (frame.type !== PANEL_PONG_TYPE || typeof frame.pingId !== 'number') {
    return null
  }
  // isSafeInteger, not isInteger: zod's .int() rejects 2**53 and above, and a
  // wider reader would admit ids the watchdog can never have issued.
  return Number.isSafeInteger(frame.pingId) && frame.pingId >= 0 ? frame.pingId : null
}

/** Reads a content-height frame and returns the height the host may apply,
 *  clamped to [MIN, MAX], or null when the frame is not one. Hand-rolled for
 *  the same reason as `readPanelPongId`: it runs on every inbound frame.
 *  NaN, Infinity and non-positive values are rejected outright rather than
 *  clamped — none of them is a height a working panel can have measured, and
 *  clamping them would let junk resize the frame. */
export function readPanelContentHeight(data: unknown): number | null {
  if (typeof data !== 'object' || data === null) {
    return null
  }
  const frame = data as { type?: unknown; height?: unknown }
  if (frame.type !== PANEL_CONTENT_HEIGHT_TYPE || typeof frame.height !== 'number') {
    return null
  }
  if (!Number.isFinite(frame.height) || frame.height <= 0) {
    return null
  }
  return Math.min(
    Math.max(Math.ceil(frame.height), PANEL_CONTENT_HEIGHT_MIN_PX),
    PANEL_CONTENT_HEIGHT_MAX_PX
  )
}

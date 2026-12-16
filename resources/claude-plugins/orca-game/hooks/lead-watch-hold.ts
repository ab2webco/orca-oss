import type { EngineInterface } from 'claude-code'

/**
 * How long the lead's watch lines have waited for the mod to hand them over, and why, so a hold
 * shows on the band and ends after a few minutes instead of holding a report for hours (ORCA-1762).
 */

/** What keeps the lines from the lead: its own turn, text in the prompt box, or Claude Code not answering the mod. */
export type LeadWatchHoldReason = 'turn' | 'draft' | 'engine'

export type LeadWatchHold = { count: number; heldMs: number; reason: LeadWatchHoldReason }

// Why 3 min: long enough for the person to finish a message, short enough that a report never waits hours.
export const LEAD_WATCH_HOLD_LIMIT_MS = 180_000
// Why: an engine call answers in milliseconds; one that has not in 10 s is not coming back soon.
export const ENGINE_CALL_MS = 10_000
// Why not at once: lines that wait out a short turn are normal and need no row.
const HOLD_SHOWN_MS = 60_000

const hold: { since?: number; count: number; reason: LeadWatchHoldReason } = {
  count: 0,
  reason: 'turn'
}

/** The pending lines changed: `count` is how many now wait, arriving at `now` when none did. */
export function noteLeadWatchPending(count: number, now: number): void {
  hold.count = count
  if (count === 0) {
    hold.since = undefined
    hold.reason = 'turn'
    return
  }
  hold.since ??= now
}

export function noteLeadWatchHoldReason(reason: LeadWatchHoldReason): void {
  hold.reason = reason
}

const leadWatchHeldMs = (now: number): number => (hold.since === undefined ? 0 : now - hold.since)

/** The hold the band shows, once lines have waited past a short turn. */
export function leadWatchHoldOf(now: number): LeadWatchHold | undefined {
  const heldMs = leadWatchHeldMs(now)
  return hold.count === 0 || heldMs < HOLD_SHOWN_MS
    ? undefined
    : { count: hold.count, heldMs, reason: hold.reason }
}

/** The line the lead reads ahead of lines the mod hands over past the hold limit. */
function leadWatchOverdueAlertOf(
  count: number,
  heldMs: number,
  reason: LeadWatchHoldReason
): string {
  const minutes = Math.max(1, Math.round(heldMs / 60_000))
  const why =
    reason === 'draft'
      ? 'behind text in the prompt box; it hands them over now and leaves that text in the box'
      : 'because Claude Code did not answer it; it hands them over now'
  return `alert the orca-game mod held ${count} watch line${count === 1 ? '' : 's'} for ${minutes} min ${why}.`
}

/** The engine's answer, or undefined when it gives none within `ms`, so a call that never returns cannot hold the lines. */
export function answeredWithin<T>(
  $: EngineInterface,
  call: Promise<T>,
  ms: number = ENGINE_CALL_MS
): Promise<T | undefined> {
  return new Promise((resolve) => {
    let isSettled = false
    const settle = (value: T | undefined): void => {
      if (!isSettled) {
        isSettled = true
        resolve(value)
      }
    }
    $.clock.after(ms, () => settle(undefined))
    call.then(settle, () => settle(undefined))
  })
}

/**
 * Whether the prompt box holds the lines now, or the alert to hand them over with once they have
 * waited past the limit: a draft left in the box, or a read Claude Code never answered, held every
 * report from 21:09 to 02:11 (ORCA-1762). A mod's submit leaves the draft in the box (ORCA-1663).
 */
export async function promptBoxHoldOf(
  $: EngineInterface,
  countOf: () => Promise<number>
): Promise<{ isHeld: boolean; overdue?: string }> {
  const box = await answeredWithin(
    $,
    $.prompt.read().catch(() => ({ text: '' }))
  )
  const held: LeadWatchHoldReason | undefined =
    box === undefined ? 'engine' : box.text.trim() !== '' ? 'draft' : undefined
  if (held === undefined) {
    return { isHeld: false }
  }
  const heldMs = leadWatchHeldMs(await $.clock.now())
  if (heldMs < LEAD_WATCH_HOLD_LIMIT_MS) {
    hold.reason = held
    return { isHeld: true }
  }
  return { isHeld: false, overdue: leadWatchOverdueAlertOf(await countOf(), heldMs, held) }
}

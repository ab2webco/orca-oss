import { markClaudeUnsentInput } from '../../shared/claude-unsent-input'
import { stripTerminalControl } from '../../shared/terminal-control-stripping'

/** `orca game rotate-lead` (ORCA-1338): a fresh lead in a new tab takes over, then the old pane closes. */

export const FRESH_LEAD_PROMPT = '/orca-game:lead fresh'
const REGISTER_POLL_MS = 1_000
// Why three seconds: the CLI in the outgoing pane reads the answer and prints it within milliseconds.
export const OUTGOING_LEAD_CLOSE_DELAY_MS = 3_000
// Why two minutes: a new Claude tab loads its plugins and runs the lead skill before it registers.
const REGISTER_POLLS = 120

export type GameLeadRotationDeps = {
  /** The outgoing pane's screen tail; a failed read throws, which refuses the rotation. */
  tailOf: (handle: string) => Promise<string[]>
  /** Opens the new lead's tab and returns its handle. */
  launch: () => Promise<string>
  /** Submits FRESH_LEAD_PROMPT in the new tab once its agent takes input; throws when it never does. */
  submit: (handle: string) => Promise<void>
  liveLead: () => Promise<string | null>
  close: (handle: string) => Promise<void>
  /** Runs `close` once the answer has left; the asking CLI runs in the outgoing pane. */
  afterAnswer: (close: () => Promise<void>) => void
  sleep: (ms: number) => Promise<void>
  /** Aborted when the asking CLI disconnects: the wait ends as if the new lead never registered. */
  signal?: AbortSignal
}

export type GameLeadRotation =
  | { rotated: true; lead: string; closed: string }
  | { rotated: false; reason: 'unsent' | 'unreadable' | 'not-registered'; lead: string | null }

/** Text typed (or a suggestion) in Claude's input box; null when the box is empty. */
async function unsentIn(
  outgoing: string,
  deps: GameLeadRotationDeps
): Promise<'unsent' | 'unreadable' | null> {
  const tail = await deps.tailOf(outgoing).catch(() => null)
  if (tail === null) {
    return 'unreadable'
  }
  const lines = tail.map((line) => stripTerminalControl(line).trimEnd())
  return markClaudeUnsentInput(lines).unsent === null ? null : 'unsent'
}

async function registered(next: string, deps: GameLeadRotationDeps): Promise<boolean> {
  try {
    await deps.submit(next)
  } catch {
    return false
  }
  let polls = 0
  while ((await deps.liveLead()) !== next) {
    if (++polls >= REGISTER_POLLS || deps.signal?.aborted) {
      return false
    }
    await deps.sleep(REGISTER_POLL_MS)
  }
  return true
}

/**
 * Closes the outgoing lead only after the new one registered, and never over text typed in it: the
 * person may be mid-message, and a closed pane loses it. Checked before the launch and again before
 * the close, since the person can type while the new lead starts.
 */
export async function rotateGameLead(
  outgoing: string,
  deps: GameLeadRotationDeps
): Promise<GameLeadRotation> {
  const before = await unsentIn(outgoing, deps)
  if (before) {
    return { rotated: false, reason: before, lead: null }
  }
  const next = await deps.launch()
  if (!(await registered(next, deps))) {
    // Why: a tab that never became the lead would otherwise stay open, empty, after every try.
    await deps.close(next).catch(() => {})
    return { rotated: false, reason: 'not-registered', lead: next }
  }
  const after = await unsentIn(outgoing, deps)
  if (after) {
    return { rotated: false, reason: after, lead: next }
  }
  // Why after the answer: closing first killed the CLI before it printed the result (ORCA-1580).
  deps.afterAnswer(() => deps.close(outgoing))
  return { rotated: true, lead: next, closed: outgoing }
}

import { claudeAccountToNameOf } from '../../shared/claude-lead-account-choice'
import { markClaudeUnsentInput } from '../../shared/claude-unsent-input'
import { stripTerminalControl } from '../../shared/terminal-control-stripping'
import {
  freshLeadAccountNoteOf,
  launchOnLeadAccount,
  type GameLeadAccount
} from './orchestrator-game-lead-account'

/** `orca game rotate-lead` (ORCA-1338): a fresh lead in a new tab takes over, then the old pane closes. */

export const FRESH_LEAD_PROMPT = '/orca-game:lead fresh'
const REGISTER_POLL_MS = 1_000
// Why three seconds: the CLI in the outgoing pane reads the answer and prints it within milliseconds.
export const OUTGOING_LEAD_CLOSE_DELAY_MS = 3_000
// Why 150 s from the launch: the asking CLI gives up at 180 s, and an answer after that never reaches the lead (ORCA-1607).
export const ROTATION_BUDGET_MS = 150_000

export type GameLeadRotationDeps = {
  /** The outgoing pane's screen tail; a failed read throws, which refuses the rotation. */
  tailOf: (handle: string) => Promise<string[]>
  /** Opens the new lead's tab, on `accountId` when given (else the account a new tab gets), and returns its handle. */
  launch: (accountId?: string) => Promise<string>
  /** The Claude account a pane runs on; null when Orca cannot tell, as over SSH. */
  accountOf: (handle: string) => Promise<GameLeadAccount | null>
  /** The account a new tab beside that pane gets with none named (null: the own login); undefined when Orca cannot tell. */
  newTabAccountOf: (handle: string) => Promise<string | null | undefined>
  /** Whether `accountId` itself made the launch fail (removed, or held by a shared terminal), so another may start. */
  isAccountRefusal: (accountId: string, error: unknown) => boolean
  /** Submits FRESH_LEAD_PROMPT in the new tab once its agent takes input; throws when it never does. */
  submit: (handle: string) => Promise<void>
  liveLead: () => Promise<string | null>
  close: (handle: string) => Promise<void>
  /** Runs `close` once the answer has left; the asking CLI runs in the outgoing pane. */
  afterAnswer: (close: () => Promise<void>) => void
  /** Puts a notice in the person's Inbox; false when it could not. */
  tellOwner: (line: string) => Promise<boolean>
  now: () => number
  sleep: (ms: number) => Promise<void>
  /** Aborted when the asking CLI disconnects: the wait ends as if the new lead never registered. */
  signal?: AbortSignal
}

/** Why a new tab did not take over; `detail` reads after "the new tab <handle>". */
type GameLeadTakeoverFailure = { cause: 'not-ready' | 'not-registered'; detail: string }

// Why `reason` stays not-registered for both causes: a CLI older than ORCA-1607 prints a line for that one.
// Why `accountNote` optional: an older CLI ignores it, and the person's Inbox has it either way (ORCA-1837).
export type GameLeadRotation =
  | { rotated: true; lead: string; closed: string; accountNote?: string }
  | {
      rotated: false
      reason: 'unsent' | 'unreadable' | 'not-registered'
      lead: string | null
      cause?: GameLeadTakeoverFailure['cause']
      detail?: string
      /** Set once a tab was opened and closed again: whether the person's Inbox has the notice. */
      ownerTold?: boolean
      /** Which account the fresh lead that took over runs on, when not the outgoing lead's. */
      accountNote?: string
    }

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

const messageOf = (error: unknown): string =>
  (error instanceof Error ? error.message : String(error)).replace(/\s+/g, ' ').trim()

async function takeoverFailureOf(
  next: string,
  deps: GameLeadRotationDeps,
  deadline: number
): Promise<GameLeadTakeoverFailure | null> {
  try {
    await deps.submit(next)
  } catch (error) {
    return { cause: 'not-ready', detail: `never took its prompt (${messageOf(error)})` }
  }
  while ((await deps.liveLead()) !== next) {
    if (deps.signal?.aborted) {
      return { cause: 'not-registered', detail: 'stopped waiting when the asking CLI disconnected' }
    }
    if (deps.now() >= deadline) {
      const seconds = Math.round(ROTATION_BUDGET_MS / 1_000)
      return { cause: 'not-registered', detail: `did not become the lead within ${seconds} s` }
    }
    await deps.sleep(REGISTER_POLL_MS)
  }
  return null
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
  const deadline = deps.now() + ROTATION_BUDGET_MS
  const from = await deps.accountOf(outgoing).catch(() => null)
  const newTab =
    from?.id && !from.pinned
      ? await deps.newTabAccountOf(outgoing).catch(() => undefined)
      : undefined
  const named = claudeAccountToNameOf({
    pane: from && { accountId: from.id, pinned: from.pinned },
    newTab
  })
  const { handle: next, refused } = await launchOnLeadAccount(named, deps)
  const failure = await takeoverFailureOf(next, deps, deadline)
  if (failure) {
    // Why: a tab that never became the lead would otherwise stay open, empty, after every try.
    await deps.close(next).catch(() => {})
    // Why the person too: the asking CLI may be gone, and the person asked for the fresh lead (ORCA-1607).
    const ownerTold = await deps
      .tellOwner(
        `Orca could not start a fresh lead: the new tab ${next} ${failure.detail}. Orca closed that tab, and ${outgoing} keeps leading.`
      )
      .catch(() => false)
    return { rotated: false, reason: 'not-registered', lead: next, ...failure, ownerTold }
  }
  const to = await deps.accountOf(next).catch(() => null)
  const accountNote = freshLeadAccountNoteOf({ from, to, ...(refused ? { refused } : {}) })
  if (accountNote) {
    // Why the Inbox: a lead on an account without the project's tools leaves messages unread (ORCA-1837).
    await deps.tellOwner(`Orca started a fresh lead ${next}. ${accountNote}`).catch(() => false)
  }
  const note = accountNote ? { accountNote } : {}
  const after = await unsentIn(outgoing, deps)
  if (after) {
    return { rotated: false, reason: after, lead: next, ...note }
  }
  // Why after the answer: closing first killed the CLI before it printed the result (ORCA-1580).
  deps.afterAnswer(() => deps.close(outgoing))
  return { rotated: true, lead: next, closed: outgoing, ...note }
}

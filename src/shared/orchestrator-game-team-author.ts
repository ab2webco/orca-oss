/** Who wrote a Team thread post when the sender is a handle the lead no longer answers to (ORCA-1742). */
import { GAME_OWNER_HANDLE, type GameInboxMail } from './orchestrator-game-inbox'
import type { GameTeamAuthor } from './orchestrator-game-team-thread'

// Why: an agent pane's or a Run's own address; `orchestration reply` signs with the pane's handle now,
// which a reminted, rotated or closed lead pane no longer shares with the lead's addresses.
const LEAD_SIDE_HANDLE = /^(term_|run:)/

/** An author an older host sent as a raw lead-side handle reads as the lead, never the handle. */
export function gameTeamAuthorOf(author: GameTeamAuthor): GameTeamAuthor {
  return author.kind === 'other' && LEAD_SIDE_HANDLE.test(author.label) ? { kind: 'lead' } : author
}

/**
 * Whether a row's sender is the project's lead: its addresses now, a handle the person's words
 * went to or that dispatched work, or a lead-side handle that is no member's and no peer lead's.
 */
export function gameTeamLeadSenderOf(args: {
  rows: readonly GameInboxMail[]
  lead: ReadonlySet<string>
  /** A member's address or a peer lead's handle: never this project's lead. */
  isOtherAgent: (handle: string) => boolean
}): (row: GameInboxMail) => boolean {
  const { rows, isOtherAgent } = args
  const known = new Set(args.lead)
  for (const row of rows) {
    // Why: the person writes only to a lead; a member's answer goes through the lead's Run.
    if (row.from_handle === GAME_OWNER_HANDLE && !isOtherAgent(row.to_handle)) {
      known.add(row.to_handle)
    }
    if (row.type === 'dispatch' && !isOtherAgent(row.from_handle)) {
      known.add(row.from_handle)
    }
  }
  const byId = new Map(rows.map((row) => [row.id, row]))
  return (row) => {
    const from = row.from_handle
    if (known.has(from)) {
      return true
    }
    if (from === GAME_OWNER_HANDLE || isOtherAgent(from)) {
      return false
    }
    const answered = row.reply_to ? byId.get(row.reply_to) : undefined
    return (
      LEAD_SIDE_HANDLE.test(from) ||
      row.to_handle === GAME_OWNER_HANDLE ||
      (answered !== undefined && known.has(answered.to_handle))
    )
  }
}

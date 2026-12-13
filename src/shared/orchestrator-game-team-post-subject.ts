import type { GameTeamPost } from './orchestrator-game-team-thread'

// Why: Orca's own subjects that only name the kind; the badge already says it (ORCA-1702 review).
const KIND_ONLY_SUBJECTS: ReadonlySet<string> = new Set([
  'question',
  'decision',
  'escalation',
  'report',
  'status',
  'merge ready',
  'handoff'
])

/**
 * The title a Team thread post shows, on the desktop and the phone; null when it would only repeat
 * its ticket, its body, its kind or the "Re:" line of what it answers.
 */
export function gameTeamPostSubjectOf(post: GameTeamPost, isReply: boolean): string | null {
  const trimmed = post.subject.trim()
  const ticket = post.ticket
  // Why: members prefix subjects with their ticket, which the post already names.
  const subject =
    ticket && trimmed.toUpperCase().startsWith(`${ticket.toUpperCase()}:`)
      ? trimmed.slice(ticket.length + 1).trimStart()
      : trimmed
  return subject !== '' &&
    subject !== post.body.trim() &&
    !(isReply && /^re:/i.test(subject)) &&
    !KIND_ONLY_SUBJECTS.has(subject.toLowerCase())
    ? subject
    : null
}

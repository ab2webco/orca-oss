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

// Why: Orca's own English subject for the person's Team thread post, which a reply repeats as "Re: …".
const OWNER_POST_REPLY = /^(?:re:\s*)+owner in the team thread(?: on [^:]*)?:\s*/i

/**
 * The person's words a post answers, for a short quote in place of the internal subject (ORCA-1742):
 * from the answered post when it is in the thread, else from the reply's own subject.
 */
export function gameTeamOwnerQuoteOf(
  post: GameTeamPost,
  answered: GameTeamPost | undefined
): string | null {
  if (answered?.author.kind === 'owner') {
    return answered.body.trim() || null
  }
  const subject = post.subject.trim()
  const prefix = OWNER_POST_REPLY.exec(subject)
  return (prefix && subject.slice(prefix[0].length).trim()) || null
}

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
    !OWNER_POST_REPLY.test(subject) &&
    !KIND_ONLY_SUBJECTS.has(subject.toLowerCase())
    ? subject
    : null
}

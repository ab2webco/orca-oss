/** `@name` in the Team thread: who a post addresses, by character name or ticket (ORCA-1754). */

export type GameTeamMentionable = { ticket: string; name: string | null }

const escaped = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')

/** The tickets a text mentions, in the order they appear; an e-mail address is no mention. */
export function gameTeamMentionedTickets(
  text: string,
  members: readonly GameTeamMentionable[]
): string[] {
  const found: { ticket: string; at: number }[] = []
  for (const member of members) {
    const names = [member.ticket, member.name].filter((one): one is string => Boolean(one?.trim()))
    for (const name of names) {
      const at = text.search(new RegExp(`(?:^|[^\\w@.])@${escaped(name.trim())}(?![\\w-])`, 'i'))
      if (at >= 0) {
        found.push({ ticket: member.ticket, at })
        break
      }
    }
  }
  return [...new Set(found.sort((a, b) => a.at - b.at).map((one) => one.ticket))]
}

/** The `@word` being typed at the caret, for the composer's member list; null when none is. */
export function gameTeamMentionQueryAt(
  text: string,
  caret: number
): { start: number; query: string } | null {
  const before = text.slice(0, caret)
  const match = /(?:^|\s)@([\w-]*)$/.exec(before)
  return match ? { start: caret - match[1]!.length - 1, query: match[1]! } : null
}

/** The members whose name or ticket starts with the typed query, in roster order. */
export function gameTeamMentionMatches<T extends GameTeamMentionable>(
  members: readonly T[],
  query: string
): T[] {
  const typed = query.toLowerCase()
  return members.filter(
    (member) =>
      member.ticket.toLowerCase().startsWith(typed) ||
      (member.name?.toLowerCase().startsWith(typed) ?? false)
  )
}

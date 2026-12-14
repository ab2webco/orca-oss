import { memberNameOf, nextMemberName } from './orchestrator-game-member-names'
import type { GameMemberName } from './orchestrator-game-member-names'
import type { GameAgent } from './orchestrator-game-state'
import { ticketInText } from './orchestrator-game-ticket-id'

/** True for `NETSA-207 Replace…`: a ticket and its title, not a name that mentions a ticket. */
export function isTicketTitle(shown: string): boolean {
  const ticket = ticketInText(shown)
  return ticket !== null && shown.trimStart().toUpperCase().startsWith(ticket)
}

/** A member's own name: its `<name> · ` prefix, else its shown name unless that is a ticket and its title. */
function launchedNameOf(agent: GameAgent): string | null {
  const shown = agent.displayName ?? agent.worktree?.displayName ?? agent.paneKey
  return memberNameOf(shown) ?? (isTicketTitle(shown) ? null : shown)
}

/** Each member's name: its own character, else the next free roster one, never its ticket title (V30). */
export function memberNamesOf(
  agents: readonly GameAgent[],
  roster: readonly GameMemberName[],
  taken: readonly string[],
  locale: string
): (string | null)[] {
  const launched = agents.map(launchedNameOf)
  const inUse = [...taken, ...launched.filter((one): one is string => one !== null)]
  return launched.map((name) => {
    if (name !== null) {
      return name
    }
    const next = nextMemberName(roster, inUse, locale)
    if (next !== null) {
      inUse.push(next)
    }
    return next
  })
}

/** A paused or queued member's recorded name as a character: its `<name> · ` prefix, never its ticket alone. */
export function recordedMemberNameOf(recorded: string | null | undefined): string | null {
  if (!recorded) {
    return null
  }
  return memberNameOf(recorded) ?? (isTicketTitle(recorded) ? null : recorded)
}

/**
 * Each paused or queued member's name: its recorded character, else the next free roster one, so it
 * reads by a character and not its ticket. `taken` holds the lead's and live members' names.
 */
export function offlineMemberNamesOf(
  recorded: readonly (string | null)[],
  roster: readonly GameMemberName[],
  taken: readonly string[],
  locale: string
): (string | null)[] {
  const inUse = [...taken, ...recorded.filter((one): one is string => one !== null)]
  return recorded.map((name) => {
    if (name !== null) {
      return name
    }
    const next = nextMemberName(roster, inUse, locale)
    if (next !== null) {
      inUse.push(next)
    }
    return next
  })
}

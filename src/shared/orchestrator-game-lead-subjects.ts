import { gameFleetMembersOf, memberPhaseOf, ticketOfMember } from './orchestrator-game-fleet-verbs'
import type { GameLeadAlertInput } from './orchestrator-game-lead-alerts'
import { hasPrNamingTicket, hasPrOnBranch } from './orchestrator-game-member-pr-alerts'
import type { GameAgent } from './orchestrator-game-state'

/**
 * What the lead watch and `game settle` call one subject, a ticket or a PR (`#1907`), and the state
 * that ends a hold on it: a new head, a merge, a PR opening, or its member stopping, gone or blocked (ORCA-1740).
 */

/** `#1907`, `1907` or a ticket id, as the watch keys it; null for anything else. */
export function gameLeadSubjectOf(raw: string): string | null {
  const text = raw.trim()
  const pr = /^(?:pr\s*)?#?(\d+)$/i.exec(text)
  if (pr) {
    return `#${pr[1]}`
  }
  return /^[A-Z][A-Z0-9_]*-\d+$/i.test(text) ? text.toUpperCase() : null
}

const prStateOf = (review: NonNullable<GameAgent['review']>): string =>
  `${review.state}@${review.headSha ?? ''}`

// Why coarse: working and idle swap on every turn; a hold ends when the member stops, leaves or needs the lead.
function presenceOf(agent: GameAgent, now: number): string {
  if (agent.remote?.gone) {
    return 'gone'
  }
  const phase = memberPhaseOf(agent, now)
  return phase === 'needs-you' || phase === 'limited' || phase === 'finished' ? phase : 'live'
}

/** Each subject the lead can hold now, with its state; a hold lasts while that state does. */
export function gameLeadSubjectStatesOf(
  state: GameLeadAlertInput,
  now: number = Date.now()
): Map<string, string> {
  const states = new Map<string, string>()
  for (const agent of gameFleetMembersOf(state)) {
    const review = agent.review
    const ticket = ticketOfMember(agent)
    if (review) {
      states.set(`#${review.number}`, prStateOf(review))
    }
    if (ticket) {
      const listed =
        hasPrNamingTicket(state, ticket) || hasPrOnBranch(state, agent.worktree?.branch ?? null)
      const pr = review ? `#${review.number} ${prStateOf(review)}` : listed ? 'PR listed' : 'no PR'
      states.set(ticket, `${agent.paneKey}|${pr}|${presenceOf(agent, now)}`)
    }
  }
  for (const entry of state.project?.queue?.entries ?? []) {
    if (!states.has(entry.id)) {
      states.set(entry.id, `queued@${entry.since ?? ''}`)
    }
  }
  return states
}

/** One hold the lead set with `game settle`: quiet for `subject` while its state stays `state`. */
export type GameLeadSettle = {
  subject: string
  reason: string
  state: string
  at: number
}

/** Where the host keeps a lead's holds: the lead watch cursor store, under its own key, so no new method is needed. */
export const gameLeadSettleKeyOf = (leadKey: string): string => `settled:${leadKey}`

export function parseGameLeadSettles(entries: readonly string[]): GameLeadSettle[] {
  return entries.flatMap((entry) => {
    try {
      const one = JSON.parse(entry) as Partial<GameLeadSettle>
      return typeof one.subject === 'string' &&
        typeof one.reason === 'string' &&
        typeof one.state === 'string' &&
        typeof one.at === 'number'
        ? [
            {
              subject: one.subject,
              reason: one.reason,
              state: one.state,
              at: one.at
            }
          ]
        : []
    } catch {
      return []
    }
  })
}

export const formatGameLeadSettles = (settles: readonly GameLeadSettle[]): string[] =>
  settles.map((one) => JSON.stringify(one))

/** The holds still in force: their subject is still there, at the state it had when held. */
export const liveGameLeadSettlesOf = (
  settles: readonly GameLeadSettle[],
  states: ReadonlyMap<string, string>
): GameLeadSettle[] => settles.filter((one) => states.get(one.subject) === one.state)

import type { GameMemberPhase } from './orchestrator-game-member-phase'
import { gameRemoveKeyOf } from './orchestrator-game-remove-target'
import type { GameAgent } from './orchestrator-game-state'

type Built<Row> = { agent: GameAgent; row: Row }
type DuplicateRow = {
  ticket: string | null
  phase: GameMemberPhase
  name: string
  host: string | null
  next: string
  sameTicketAs: string | null
}

// Why this order: the member still doing the ticket's work is the one to keep.
const LIVENESS: Record<GameMemberPhase, number> = {
  'needs-you': 0,
  limited: 0,
  working: 0,
  unknown: 1,
  idle: 2,
  asleep: 3,
  finished: 4
}

const whereOf = (row: DuplicateRow): string => (row.host ? `${row.name} on ${row.host}` : row.name)

// Why: a found session, a failed start or a member gone from its host already names its own way out.
const hasOwnWayOut = (agent: GameAgent): boolean =>
  agent.found === true || agent.remote?.startFailed === true || agent.remote?.gone === true

export type TicketHolder = {
  key: string
  ticket: string | null
  phase: GameMemberPhase
  hookAt: number
  where: string
  ownWayOut: boolean
}

export type DuplicateTicket = {
  /** The member that keeps the ticket, as "name[ on host]". */
  liveWhere: string
  holders: number
  /** Only a holder strictly less live than the kept one is offered a stop; a working, needs-you or limited one never is. */
  freeable: boolean
}

/** The holders that share a ticket with a more live one, by holder key: one rule for the fleet and the Team card (ORCA-1839). */
export function duplicateTicketsOf(holders: TicketHolder[]): Map<string, DuplicateTicket> {
  const byTicket = new Map<string, TicketHolder[]>()
  for (const one of holders) {
    if (one.ticket) {
      byTicket.set(one.ticket, [...(byTicket.get(one.ticket) ?? []), one])
    }
  }
  const found = new Map<string, DuplicateTicket>()
  for (const group of byTicket.values()) {
    if (group.length < 2) {
      continue
    }
    const [live, ...others] = [...group].sort(
      (a, b) => LIVENESS[a.phase] - LIVENESS[b.phase] || b.hookAt - a.hookAt
    )
    for (const other of others) {
      found.set(other.key, {
        liveWhere: live.where,
        holders: group.length,
        freeable:
          !other.ownWayOut &&
          LIVENESS[other.phase] > LIVENESS[live.phase] &&
          LIVENESS[other.phase] > 0
      })
    }
  }
  return found
}

/**
 * A ticket two members hold, as when it moved to another machine and left its first member asleep
 * (ORCA-1839): each other member names the live one, and a less live one gets the stop that frees only itself.
 */
export function withDuplicateTickets<Row extends DuplicateRow>(built: Built<Row>[]): Row[] {
  const found = duplicateTicketsOf(
    built.map((one) => ({
      key: one.agent.paneKey,
      ticket: one.row.ticket,
      phase: one.row.phase,
      hookAt: one.agent.hookAt ?? 0,
      where: whereOf(one.row),
      ownWayOut: hasOwnWayOut(one.agent)
    }))
  )
  return built.map((one) => {
    const dup = found.get(one.agent.paneKey)
    if (!dup) {
      return one.row
    }
    return {
      ...one.row,
      sameTicketAs: dup.liveWhere,
      next: dup.freeable
        ? `${one.row.ticket} has ${dup.holders} members; ${dup.liveWhere} is the live one: free this one with orca game stop ${gameRemoveKeyOf(one.agent.paneKey)}`
        : one.row.next
    }
  })
}

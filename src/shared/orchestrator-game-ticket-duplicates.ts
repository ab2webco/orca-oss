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

/**
 * A ticket two members hold, as when it moved to another machine and left its first member asleep
 * (ORCA-1839): each other member names the live one and the stop that frees only itself.
 */
export function withDuplicateTickets<Row extends DuplicateRow>(built: Built<Row>[]): Row[] {
  const byTicket = new Map<string, Built<Row>[]>()
  for (const one of built) {
    if (one.row.ticket) {
      byTicket.set(one.row.ticket, [...(byTicket.get(one.row.ticket) ?? []), one])
    }
  }
  const freed = new Map<Built<Row>, Row>()
  for (const [ticket, holders] of byTicket) {
    if (holders.length < 2) {
      continue
    }
    const [live, ...others] = [...holders].sort(
      (a, b) =>
        LIVENESS[a.row.phase] - LIVENESS[b.row.phase] ||
        (b.agent.hookAt ?? 0) - (a.agent.hookAt ?? 0)
    )
    const liveWhere = whereOf(live.row)
    for (const other of others) {
      freed.set(other, {
        ...other.row,
        sameTicketAs: liveWhere,
        next: hasOwnWayOut(other.agent)
          ? other.row.next
          : `${ticket} has ${holders.length} members; ${liveWhere} is the live one: free this one with orca game stop ${gameRemoveKeyOf(other.agent.paneKey)}`
      })
    }
  }
  return built.map((one) => freed.get(one) ?? one.row)
}

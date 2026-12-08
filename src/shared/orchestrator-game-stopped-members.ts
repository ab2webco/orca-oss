import {
  gameFleetMembersOf,
  ticketOfMember,
  type GameFleetInput,
  type GameFleetRow
} from './orchestrator-game-fleet-verbs'

/**
 * Tickets whose member this lead ran, as one watch saw them across reads (ORCA-1620). A host can
 * still list a stopped member's pane, which then reads as a found leftover the lead already ended.
 */
export type GameStoppedMembers = {
  /** Tickets this lead's own members held at the last read; null before the first. */
  held: Set<string> | null
  /** Tickets whose member left this lead's fleet since, until a member of its holds it again. */
  stopped: Set<string>
}

export const emptyGameStoppedMembers = (): GameStoppedMembers => ({
  held: null,
  stopped: new Set()
})

export function rememberStoppedMembers(state: GameFleetInput, memory: GameStoppedMembers): void {
  const held = new Set(
    gameFleetMembersOf(state).flatMap((agent) => (agent.found ? [] : (ticketOfMember(agent) ?? [])))
  )
  for (const ticket of memory.held ?? []) {
    if (!held.has(ticket)) {
      memory.stopped.add(ticket)
    }
  }
  for (const ticket of held) {
    memory.stopped.delete(ticket)
  }
  memory.held = held
}

/** A found session of a ticket whose member this lead stopped: its alerts are held, not printed. */
export const isStoppedLeftover = (
  row: Pick<GameFleetRow, 'found' | 'ticket'>,
  stopped: ReadonlySet<string>
): boolean => row.found && row.ticket !== null && stopped.has(row.ticket)

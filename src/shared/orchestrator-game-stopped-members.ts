import {
  gameFleetMembersOf,
  ticketOfMember,
  type GameFleetInput,
  type GameFleetRow
} from './orchestrator-game-fleet-verbs'

/**
 * How long a stopped member's host pane may still be listed before its release closes it (ORCA-1623):
 * the release can take its 30 s host call and a 15 s status read. The home claims the worktree that
 * long, and the lead watch holds its leftover quiet as long; past it, the pane outlived its release.
 */
export const STOPPED_MEMBER_RELEASE_GRACE_MS = 120_000

/**
 * Tickets whose member this lead ran, as one watch saw them across reads (ORCA-1620). A host can
 * still list a stopped member's pane, which then reads as a found leftover the lead already ended.
 */
export type GameStoppedMembers = {
  /** Tickets this lead's own members held at the last read; null before the first. */
  held: Set<string> | null
  /** Tickets whose member left this lead's fleet since, with when (ms), until a member of its holds it again. */
  stopped: Map<string, number>
}

export const emptyGameStoppedMembers = (): GameStoppedMembers => ({
  held: null,
  stopped: new Map()
})

export function rememberStoppedMembers(
  state: GameFleetInput,
  memory: GameStoppedMembers,
  now: number
): void {
  const held = new Set(
    gameFleetMembersOf(state).flatMap((agent) => (agent.found ? [] : (ticketOfMember(agent) ?? [])))
  )
  for (const ticket of memory.held ?? []) {
    if (!held.has(ticket) && !memory.stopped.has(ticket)) {
      memory.stopped.set(ticket, now)
    }
  }
  for (const [ticket, since] of memory.stopped) {
    // Why: past its grace a ticket quiets nothing, and the watch's cursor keeps only what still counts.
    if (held.has(ticket) || now - since >= STOPPED_MEMBER_RELEASE_GRACE_MS) {
      memory.stopped.delete(ticket)
    }
  }
  memory.held = held
}

/**
 * A found session of a ticket whose member this lead stopped within the grace: its alerts are held,
 * not printed. Past it the pane outlived its release, so it alerts once (ORCA-1623).
 */
export function isStoppedLeftover(
  row: Pick<GameFleetRow, 'found' | 'ticket'>,
  stopped: ReadonlyMap<string, number>,
  now: number
): boolean {
  const since = row.found && row.ticket !== null ? stopped.get(row.ticket) : undefined
  return since !== undefined && now - since < STOPPED_MEMBER_RELEASE_GRACE_MS
}

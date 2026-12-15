import type { GameAgent } from '../../shared/orchestrator-game-state'

/**
 * The listed members, each whose read failed marked `hostAnswered` when its host answered another
 * read of the same pass (`heard`). Why (ORCA-1741): one member's failed read is no silent host.
 */
export function withHostAnswered(
  members: readonly (GameAgent | null)[],
  heard: ReadonlySet<string>
): GameAgent[] {
  return members.flatMap((member) => {
    if (member === null) {
      return []
    }
    const remote = member.remote
    return remote && !remote.stateKnown && remote.environmentId && heard.has(remote.environmentId)
      ? [{ ...member, remote: { ...remote, hostAnswered: true as const } }]
      : [member]
  })
}

import type { GamePausedMember } from './orchestrator-game-member-sessions'
import type { GameQueuedMember } from './orchestrator-game-queued-members'
import { characterKeyOf, memberNameOf, type GameMemberName } from './orchestrator-game-member-names'
import type { TeamMemberCard } from './team-panel-model-types'

// Why: the roster folds `Merlín` and `Merlin` into one key, so the look never follows the pane.
export const characterOf = (
  roster: readonly GameMemberName[],
  shown: string | null
): string | null => {
  const name = (memberNameOf(shown) ?? shown)?.trim()
  return name ? characterKeyOf(roster, name) : null
}

/** The card of a paused or queued member, which has no live pane to read. */
export function offlineCardOf(
  member: GamePausedMember | GameQueuedMember,
  condition: 'paused' | 'queued',
  roster: readonly GameMemberName[],
  given: string | null
): TeamMemberCard {
  const paused = condition === 'paused' ? (member as GamePausedMember) : null
  const queued = condition === 'queued' ? (member as GameQueuedMember) : null
  const since = paused ? Date.parse(paused.since) : Number.NaN
  return {
    paneKey: `${condition}:${member.ticket}`,
    terminalHandle: paused?.terminal ?? null,
    worktreeId: null,
    host: { kind: 'local' },
    name: given ?? member.ticket,
    agentType: paused?.agent ?? null,
    status: condition === 'paused' ? 'risk' : 'idle',
    condition,
    since: Number.isNaN(since) ? null : since,
    liveAction: null,
    model: null,
    account: null,
    characterKey: characterOf(roster, given),
    ticket: { identifier: member.ticket, title: null, url: null, statusGroup: null },
    branch: null,
    flowPhase: null,
    summary: null,
    pr: null,
    needsYou: false,
    limitResetsAt: null,
    found: false,
    ...(queued ? { queue: { position: queued.position, waitingOn: queued.waitingOn } } : {})
  }
}

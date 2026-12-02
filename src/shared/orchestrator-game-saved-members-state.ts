import type { GameUnlistedMember } from './orchestrator-game-member-sessions'
import type { GameQueuedMember } from './orchestrator-game-queued-members'
import type { GameStatePausedMember } from './orchestrator-game-adopted-members'

/** What the lead's game state carries about its saved members; every field is absent from an older host. */
export type GameSavedMembersState = {
  /** Members this project had live that are not now (terminal ended, Orca restarted or not reporting); only for the lead, absent from an older host. */
  pausedMembers?: GameStatePausedMember[]
  /** Members whose start waits for the setup in flight; only for the lead, absent from an older host. */
  queuedMembers?: GameQueuedMember[]
  /** Saved members whose worktree runs an agent this lead does not list; only for the lead, when any. */
  unlistedMembers?: GameUnlistedMember[]
  /** Every ticket with a saved member record, finished ones too, so a discard dry run names only those (ORCA-1542). */
  savedMemberTickets?: string[]
  /** Why the saved members could not be read or saved; absent when they could. */
  pausedMembersError?: string
}

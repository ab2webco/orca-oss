import type { GameInboxThreads } from '../../../src/shared/orchestrator-game-inbox-threads'
import { parseGameInboxThreads } from '../../../src/shared/orchestrator-game-inbox-threads-parse'
import type { GameTeamThread } from '../../../src/shared/orchestrator-game-team-thread'
import { parseGameTeamThread } from '../../../src/shared/orchestrator-game-team-thread-parse'
import type { RpcClient } from '../transport/rpc-client'

export type LeadGameStateRead = { status: 'ok'; state: unknown } | { status: 'unavailable' }

// Why forbidden too: a host whose mobile allowlist predates the Team drawer refuses before dispatch.
const UNAVAILABLE_CODES = new Set(['method_not_found', 'forbidden'])

/** The same `game state` the desktop Panel reads; the pane key is what finds the lead's members. */
export async function readLeadGameState(
  client: RpcClient,
  caller: { worktreeId: string; terminalHandle: string; paneKey: string }
): Promise<LeadGameStateRead> {
  const response = await client.sendRequest('game.state', caller)
  if (!response.ok) {
    if (UNAVAILABLE_CODES.has(response.error.code)) {
      return { status: 'unavailable' }
    }
    throw new Error(response.error.message)
  }
  return { status: 'ok', state: response.result }
}

export type TeamThreadRead = GameTeamThread & { fromThreads: boolean }

export type LeadInboxThreadsRead =
  | { status: 'ok'; threads: GameInboxThreads; team: TeamThreadRead }
  | { status: 'unavailable' }

/** The lead's own Inbox and Team thread, as the desktop sheet reads them; the host never marks them read. */
export async function readLeadInboxThreads(
  client: RpcClient,
  caller: { worktreeId: string; terminalHandle: string }
): Promise<LeadInboxThreadsRead> {
  // Why both flags: an older host drops them and sends the threads the Thread merges (ORCA-1702).
  const response = await client.sendRequest('game.inboxThreads', {
    ...caller,
    team: true,
    memory: true
  })
  if (!response.ok) {
    if (UNAVAILABLE_CODES.has(response.error.code)) {
      return { status: 'unavailable' }
    }
    throw new Error(response.error.message)
  }
  return {
    status: 'ok',
    threads: parseGameInboxThreads(response.result),
    team: parseGameTeamThread(response.result)
  }
}

// Mirrors MOBILE_TEAM_THREAD_RUNTIME_CAPABILITY in src/shared/protocol-version.ts.
export const MOBILE_TEAM_THREAD_CAPABILITY = 'mobile.team-thread.v1'

export type TeamThreadReply = { id: string; text: string; ticket?: string }

const sentOrThrow = (response: Awaited<ReturnType<RpcClient['sendRequest']>>): void => {
  if (!response.ok) {
    throw new Error(response.error.message)
  }
}

/** The person's answer to a member's waiting question, sent through the lead's run. */
export async function replyInTeamThread(
  client: RpcClient,
  caller: { worktreeId: string; terminalHandle: string },
  reply: TeamThreadReply
): Promise<void> {
  sentOrThrow(await client.sendRequest('game.ownerReplyToMember', { ...caller, ...reply }))
}

/** The person's words to the whole team, or to one ticket's member, as mail to the lead. */
export async function postInTeamThread(
  client: RpcClient,
  caller: { worktreeId: string; terminalHandle: string },
  post: { text: string; ticket?: string }
): Promise<void> {
  sentOrThrow(await client.sendRequest('game.ownerPost', { ...caller, ...post }))
}

// Mirrors MOBILE_TEAM_LEVEL_RUNTIME_CAPABILITY in src/shared/protocol-version.ts.
export const MOBILE_TEAM_LEVEL_CAPABILITY = 'mobile.team-level.v1'

/** The project's characters XP summed, as the desktop panel reads it; null when the host gives no list. */
export async function readLeadXp(
  client: RpcClient,
  caller: { worktreeId: string; terminalHandle: string }
): Promise<number | null> {
  const response = await client.sendRequest('game.characters', caller)
  const characters = response.ok
    ? (response.result as { characters?: unknown } | null)?.characters
    : null
  if (!Array.isArray(characters)) {
    return null
  }
  return characters.reduce<number>((sum, one: unknown) => {
    const xp = (one as { xp?: unknown } | null)?.xp
    return typeof xp === 'number' && Number.isFinite(xp) && xp > 0 ? sum + xp : sum
  }, 0)
}

import type { GameInboxThreads } from '../../../../shared/orchestrator-game-inbox-threads'
import { parseGameInboxThreads } from '../../../../shared/orchestrator-game-inbox-threads-parse'
import type { GameTeamThread } from '../../../../shared/orchestrator-game-team-thread'
import { parseGameTeamThread } from '../../../../shared/orchestrator-game-team-thread-parse'
import { callRuntimeRpc, runtimeEnvironmentSupportsCapability } from '@/runtime/runtime-rpc-client'
import { GAME_TEAM_MENTIONS_RUNTIME_CAPABILITY } from '../../../../shared/protocol-version'
import { hasRuntimeRpcErrorCode } from '@/runtime/runtime-rpc-result'
import { translate } from '@/i18n/i18n'
import type { GameInboxScope } from './game-owner-questions-client'

const GAME_INBOX_THREADS_RPC_TIMEOUT_MS = 15_000

export type GameInboxThreadsWithTeam = GameInboxThreads & {
  /** `fromThreads` when the host is too old to send it and the per-ticket threads were merged. */
  team: GameTeamThread & {
    fromThreads: boolean
    /** The host sends `@name` posts to that member; an older one posts them to the lead (ORCA-1754). */
    mentions?: boolean
  }
}

export type GameTeamPostInput = { text: string; ticket?: string; to?: string }

/** Whether the host routes an `@name` post to the member; this build's own host always does. */
async function hostTakesMentions(scope: GameInboxScope): Promise<boolean> {
  if (scope.target.kind !== 'environment') {
    return true
  }
  try {
    return await runtimeEnvironmentSupportsCapability(
      scope.target.environmentId,
      GAME_TEAM_MENTIONS_RUNTIME_CAPABILITY,
      GAME_INBOX_THREADS_RPC_TIMEOUT_MS
    )
  } catch {
    return false
  }
}

export async function readGameInboxThreads(
  scope: GameInboxScope
): Promise<GameInboxThreadsWithTeam> {
  const [result, mentions] = await Promise.all([
    callRuntimeRpc<unknown>(
      scope.target,
      'game.inboxThreads',
      { worktreeId: scope.worktreeId, team: true, memory: true },
      { timeoutMs: GAME_INBOX_THREADS_RPC_TIMEOUT_MS }
    ),
    hostTakesMentions(scope)
  ])
  return { ...parseGameInboxThreads(result), team: { ...parseGameTeamThread(result), mentions } }
}

export type GameMemberReply = { id: string; text: string; ticket?: string }

/** The person's words for a member's question or gate, sent through the lead's run; throws why it failed. */
export async function replyToGameMember(
  scope: GameInboxScope,
  reply: GameMemberReply
): Promise<{ mode: string; delivered: boolean }> {
  const result = await callRuntimeRpc<{ mode?: unknown; delivered?: unknown }>(
    scope.target,
    'game.ownerReplyToMember',
    { worktreeId: scope.worktreeId, ...reply },
    { timeoutMs: GAME_INBOX_THREADS_RPC_TIMEOUT_MS }
  )
  return {
    mode: typeof result.mode === 'string' ? result.mode : 'reply',
    delivered: result.delivered === true
  }
}

/** The person's words to the whole team, or about one ticket, as mail to the lead; throws why it failed. */
export async function postToGameTeam(
  scope: GameInboxScope,
  post: GameTeamPostInput
): Promise<void> {
  try {
    await callRuntimeRpc<unknown>(
      scope.target,
      'game.ownerPost',
      { worktreeId: scope.worktreeId, ...post },
      { timeoutMs: GAME_INBOX_THREADS_RPC_TIMEOUT_MS }
    )
  } catch (error) {
    // Why: an older host has no game.ownerPost; say how to get it, not the RPC code.
    if (hasRuntimeRpcErrorCode(error, 'method_not_found')) {
      throw new Error(
        translate(
          'auto.components.game-inbox.gameInboxThreadsClient.postUnavailable',
          "This host's Orca cannot take messages to the team yet; update it."
        )
      )
    }
    throw error
  }
}

/** Settles a wait no reply can settle, keeping the note in the lead's inbox (ORCA-1482); throws why it failed. */
export async function settleGameInboxRow(
  scope: GameInboxScope,
  settle: { id: string; note: string }
): Promise<void> {
  await callRuntimeRpc<unknown>(
    scope.target,
    'game.inboxSettle',
    { worktreeId: scope.worktreeId, ...settle },
    { timeoutMs: GAME_INBOX_THREADS_RPC_TIMEOUT_MS }
  )
}

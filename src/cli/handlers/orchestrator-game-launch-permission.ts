import { RuntimeClientError } from '../runtime-client'
import {
  gameMemberPermissionOf,
  type GameMemberPermission,
  type GameMemberPermissionGrant
} from '../../shared/orchestrator-game-member-permission'
import { GAME_MEMBER_PERMISSION_RUNTIME_CAPABILITY } from '../../shared/protocol-version'
import type { GameMemberMcpGrantReceipt } from './orchestrator-game-launch-mcp'

/**
 * The permission a member launches with, or undefined for its host's own mode. Refuses, before any
 * task exists, one this Orca cannot apply: a reviewer is never started able to push by surprise.
 */
export function gameLaunchPermissionOf(
  ticket: string,
  agent: string,
  overrides: { permission?: GameMemberPermission },
  capabilities: readonly string[]
): GameMemberPermissionGrant | undefined {
  const args = { ticket, agent, flag: overrides.permission, capabilities }
  const permission = gameMemberPermissionOf(args)
  if (permission === 'default') {
    return undefined
  }
  const asked = args.flag
    ? `${args.ticket}: --permission ${permission}`
    : `${args.ticket} is a reviewer, which launches with --permission ${permission}; that`
  if (args.agent !== 'claude') {
    throw new RuntimeClientError(
      'invalid_argument',
      `${asked} denies tools only to a Claude member, not a ${args.agent} one. Pass --permission default.`
    )
  }
  if (!args.capabilities.includes(GAME_MEMBER_PERMISSION_RUNTIME_CAPABILITY)) {
    throw new RuntimeClientError(
      'invalid_argument',
      `${asked} needs a newer Orca app here; update or restart Orca, or pass --permission default.`
    )
  }
  return permission
}

/** A launch's MCP grant and permission, as the member record, the start and the result carry them. */
export function gameMemberNarrowingOf(
  mcp: GameMemberMcpGrantReceipt | undefined,
  permission: GameMemberPermissionGrant | undefined
) {
  return {
    // Why null: a relaunch without --mcp, or with --permission default, must drop what an earlier one saved.
    record: { mcpGrant: mcp ? mcp.granted : null, permission: permission ?? null },
    start: {
      ...(mcp ? { mcpGrant: mcp.granted } : {}),
      ...(permission ? { memberPermission: permission } : {})
    },
    result: { ...(mcp ? { mcp } : {}), ...(permission ? { permission } : {}) }
  }
}

export const gamePermissionNoteOf = (permission: GameMemberPermissionGrant | undefined): string =>
  permission === 'no-push'
    ? '\nPermission: no-push (Claude denies git push and PR merge, enqueue, approve and comment).'
    : ''

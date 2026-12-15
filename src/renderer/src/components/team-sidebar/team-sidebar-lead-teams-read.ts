import { callRuntimeRpc, type RuntimeClientTarget } from '@/runtime/runtime-rpc-client'
import { hasRuntimeRpcErrorCode } from '@/runtime/runtime-rpc-result'
import {
  parseGameLeadTeams,
  type GameLeadTeamCount
} from '../../../../shared/orchestrator-game-lead-teams'

const LEAD_TEAMS_TIMEOUT_MS = 15_000

/** Each live lead's member counts; null from a host older than `game.leadTeams` (ORCA-1757). */
export async function readTeamLeadTeams(
  target: RuntimeClientTarget
): Promise<GameLeadTeamCount[] | null> {
  try {
    const result = await callRuntimeRpc<unknown>(target, 'game.leadTeams', undefined, {
      timeoutMs: LEAD_TEAMS_TIMEOUT_MS
    })
    return parseGameLeadTeams(result)
  } catch (error) {
    if (hasRuntimeRpcErrorCode(error, 'method_not_found')) {
      return null
    }
    throw error
  }
}

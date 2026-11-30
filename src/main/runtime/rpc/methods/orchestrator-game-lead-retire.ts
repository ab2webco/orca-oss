import { z } from 'zod'
import { defineMethod, type RpcMethod } from '../core'

// Why one of two keys: the CLI names a lead, the + menu only knows the worktree it was opened from.
const GameLeadRetireParams = z.union([
  z.object({ lead: z.string().min(1).max(200) }),
  z.object({ worktreeId: z.string().min(1) })
])

/** `orca game retire-lead`: forgets a lead whose agent no longer runs, and ends its Runs' binding (ORCA-1479). */
export const ORCHESTRATOR_GAME_LEAD_RETIRE_METHODS: RpcMethod[] = [
  // Why a new method: an older host answers method_not_found, which the CLI names as an older Orca.
  defineMethod({
    name: 'game.leadRetire',
    params: GameLeadRetireParams,
    handler: async (params, { runtime }) => {
      const result = await runtime.getGameLeads().retire(params)
      if (!result.retired) {
        return result
      }
      const unboundRuns = runtime.getOrchestrationDb().unbindRetiredLeadRuns(result)
      runtime.noteGameFleetChanged()
      return { ...result, unboundRuns }
    }
  })
]

import { z } from 'zod'
import { defineMethod, type RpcMethod } from '../core'
import { requiredString } from '../schemas'

const GameMemberBranchesParams = z.object({
  worktree: requiredString('Missing worktree selector')
})

// Why on the member's own host: its worktree's reflog lives there, and `game review` asks it (ORCA-1774).
export const ORCHESTRATOR_GAME_MEMBER_BRANCHES_METHODS: RpcMethod[] = [
  defineMethod({
    name: 'game.memberBranches',
    params: GameMemberBranchesParams,
    handler: async (params, { runtime }) => ({
      branches: await runtime.getRuntimeGameMemberBranches(params.worktree)
    })
  })
]

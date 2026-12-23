import { z } from 'zod'
import { gameMemberBranchesOfReflog } from '../../../../shared/orchestrator-game-member-branches'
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
      branches: gameMemberBranchesOfReflog(
        await runtime.getRuntimeGitHeadReflogSubjects(params.worktree)
      )
    })
  })
]

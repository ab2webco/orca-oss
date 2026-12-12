import { z } from 'zod'
import { defineMethod, type RpcMethod } from '../core'
import { OptionalMcpGrant } from './orchestration-worker-start-schema'

const GameMemberMcpGrantParams = z.object({
  worktreeId: z.string().optional(),
  terminalHandle: z.string().optional(),
  ticket: z.string().regex(/^[A-Za-z0-9][A-Za-z0-9_-]{0,39}$/),
  /** Absent to read; the servers to allow (`[]` for none) to replace it; null to allow all again. */
  grant: OptionalMcpGrant.nullable()
})

/** A member's MCP grant (ORCA-1669): the lead reads and sets it; it applies at the next launch or resume. */
export const ORCHESTRATOR_GAME_MEMBER_MCP_GRANT_METHODS: RpcMethod[] = [
  defineMethod({
    name: 'game.memberMcpGrant',
    params: GameMemberMcpGrantParams,
    handler: (params, { runtime }) =>
      runtime.gameMemberMcpGrant({
        worktreeId: params.worktreeId,
        terminalHandle: params.terminalHandle,
        ticket: params.ticket,
        ...(params.grant === undefined ? {} : { grant: params.grant })
      })
  })
]

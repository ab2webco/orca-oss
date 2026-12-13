import { z } from 'zod'
import { defineMethod, type RpcMethod } from '../core'
import { gameTeamThreadWithLessons } from '../../../../shared/orchestrator-game-team-thread-memory'

const GameInboxThreadsParams = z
  .object({
    worktreeId: z.string().optional(),
    terminalHandle: z.string().optional(),
    team: z.boolean().optional(),
    // Why asked for: a build that cannot draw a memory chip would show it as the member's own note.
    memory: z.boolean().optional()
  })
  .optional()

/** The person's Inbox threads and, when asked, the Team thread with its memory chips (ORCA-1702). */
export const ORCHESTRATOR_GAME_INBOX_THREADS_METHODS: RpcMethod[] = [
  defineMethod({
    name: 'game.inboxThreads',
    params: GameInboxThreadsParams,
    handler: async (params, { runtime }) => {
      const caller = { worktreeId: params?.worktreeId, terminalHandle: params?.terminalHandle }
      const read = await runtime.getGameBoard().inboxThreads({ ...caller, team: params?.team })
      if (!read.team || params?.memory !== true) {
        return read
      }
      // Why never throw: a store that cannot be read costs the chips, never the thread.
      const lessons = await runtime.listGameLessonsKept(caller).catch(() => [])
      return { ...read, team: gameTeamThreadWithLessons(read.team, lessons) }
    }
  })
]

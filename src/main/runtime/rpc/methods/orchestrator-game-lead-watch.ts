import { z } from 'zod'
import { defineMethod, type RpcMethod } from '../core'
import { requiredString } from '../schemas'

const GameLeadWatchCursorParams = z.object({ key: requiredString('Missing key') })

const GameLeadWatchAckParams = GameLeadWatchCursorParams.extend({
  alerts: z.array(z.string()).max(1000)
})

/** The lead watch's alert cursor on its host, so a watch that restarts repeats no alert (ORCA-1338). */
export const ORCHESTRATOR_GAME_LEAD_WATCH_METHODS: RpcMethod[] = [
  defineMethod({
    name: 'game.leadWatchCursor',
    params: GameLeadWatchCursorParams,
    handler: async (params, { runtime }) => ({
      cursor: await runtime.readGameLeadWatchCursor(params.key)
    })
  }),
  defineMethod({
    name: 'game.leadWatchAck',
    params: GameLeadWatchAckParams,
    handler: async ({ key, alerts }, { runtime }) => {
      await runtime.ackGameLeadWatch(key, alerts)
      return { acked: true }
    }
  })
]

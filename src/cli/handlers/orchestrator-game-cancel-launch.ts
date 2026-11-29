import type { CommandHandler } from '../dispatch'
import { printResult } from '../format'
import { RuntimeClientError } from '../runtime-client'
import { callGameBoard, gameBoardCaller } from './orchestrator-game-board-call'

type GameLaunchCancel = { ticket: string; taskId: string; waitedOn: string }

/** `orca game cancel-launch`: a queued launch leaves the setup queue and never starts (ORCA-1480). */
export const ORCHESTRATOR_GAME_CANCEL_LAUNCH_HANDLERS: Record<string, CommandHandler> = {
  'game cancel-launch': async ({ flags, client, json }) => {
    const raw = flags.get('launch')
    const key = typeof raw === 'string' ? raw.trim() : ''
    if (!key) {
      throw new RuntimeClientError('invalid_argument', 'Name the launch: a ticket or a task id.')
    }
    const response = await callGameBoard<GameLaunchCancel>(
      client,
      'game.launchCancel',
      { ...gameBoardCaller(), key },
      'launch cancels'
    )
    printResult(
      response,
      json,
      (result) =>
        `Cancelled the queued launch of ${result.ticket} (it waited on ${result.waitedOn}); its task ${result.taskId} ended and nothing starts.`
    )
  }
}

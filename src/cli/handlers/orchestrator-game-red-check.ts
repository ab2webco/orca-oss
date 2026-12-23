import type { CommandHandler } from '../dispatch'
import { printResult } from '../format'
import {
  formatGameRedCheck,
  type GameRedCheckResult
} from '../../shared/orchestrator-game-red-check'
import { readCallerGameState } from './orchestrator-game-launch'
import {
  findGameReviewAuthor,
  gameReviewBranchReadsOf,
  gameReviewTargetOf
} from './orchestrator-game-review-author'

/** `orca game red-check`: which of a PR's new tests CI saw fail on the base (ORCA-1596). */
export const ORCHESTRATOR_GAME_RED_CHECK_HANDLERS: Record<string, CommandHandler> = {
  'game red-check': async ({ flags, client, json }) => {
    const target = gameReviewTargetOf(flags.get('target'))
    // Why a ticket or number goes through the state: only a member's PR has one there.
    const url =
      'url' in target
        ? target.url
        : (
            await findGameReviewAuthor(
              (
                await readCallerGameState(client)
              ).result,
              target,
              gameReviewBranchReadsOf(client)
            )
          ).review.url
    const response = await client.call<GameRedCheckResult>('game.redCheck', { url })
    printResult(response, json, (result) => formatGameRedCheck(result).join('\n'))
  }
}

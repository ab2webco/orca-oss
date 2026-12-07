import type { GameAgent } from '../../shared/orchestrator-game-state'
import { gameStewardOutcomeOf } from '../../shared/orchestrator-game-steward-outcome'
import type { GameStewardLog } from './orchestrator-game-steward-log'

/**
 * Writes each member's PR outcome to its ticket's steward log on the lead's host (ORCA-1605). A paired
 * host's member logs its decisions on that host, so its relayed ones are kept here too: the lead's
 * log then holds every member's runs and outcomes, whichever host it ran on.
 */
export async function recordGameStewardOutcomes(
  log: Pick<GameStewardLog, 'append' | 'appendOutcome'>,
  projectKey: string,
  agents: readonly GameAgent[],
  now: number
): Promise<number> {
  const written = await Promise.all(
    agents.map(async ({ isMember, remote, steward, review }) => {
      const ticket = steward?.ticket
      if (!isMember || !steward || !ticket) {
        return 0
      }
      const decisions =
        remote && steward.decisions.length > 0 ? await log.append(projectKey, steward) : 0
      const outcome = review ? gameStewardOutcomeOf(review, now) : null
      const outcomes = outcome
        ? await log.appendOutcome(projectKey, {
            ticket,
            session: steward.session,
            outcome
          })
        : 0
      return decisions + outcomes
    })
  )
  return written.reduce((sum, one) => sum + one, 0)
}

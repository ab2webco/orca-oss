import type { RuntimeClient } from '../runtime-client'
import { gameBoardCaller } from './orchestrator-game-board-call'
import { writeGameHandoff } from './orchestrator-game-handoff'
import { DEFAULT_GAME_COMPACTION_LIMIT } from '../../shared/orchestrator-game-lead'
import type { GameLeadAlert } from '../../shared/orchestrator-game-lead-alerts'
import type { OrchestratorGameState } from '../../shared/orchestrator-game-state'

/** The lead watch's compaction-limit step (ORCA-1338): a handoff and an offer of a fresh lead. */

const KEY_PREFIX = 'compaction-limit:'

export const isCompactionLimitAlert = (alert: GameLeadAlert): boolean =>
  alert.key.startsWith(KEY_PREFIX)

/**
 * Holds while the lead's conversation is at its limit, keyed by conversation so the watch's cursor acts
 * once per conversation, across restarts. An unknown count never holds: no hook is not zero compactions.
 */
export function compactionLimitAlertOf(state: OrchestratorGameState): GameLeadAlert | null {
  const counted = state.leadCompactions
  if (!counted || state.role === 'member') {
    return null
  }
  const limit = state.lead?.compactionLimit ?? DEFAULT_GAME_COMPACTION_LIMIT
  return counted.count >= limit
    ? {
        key: `${KEY_PREFIX}${counted.sessionId}`,
        line: `The lead's conversation reached ${counted.count} compactions, at its limit of ${limit}.`
      }
    : null
}

/**
 * The limit alerts to hold this read. Why the told ones stay while the count is unknown: the cursor forgets
 * a key whose alert stops holding, and a read that cannot count (a restart, a reload) is not below the limit.
 */
export function compactionLimitAlertsOf(
  state: OrchestratorGameState,
  printed: ReadonlySet<string>
): GameLeadAlert[] {
  const limit = compactionLimitAlertOf(state)
  if (limit || state.leadCompactions) {
    return limit ? [limit] : []
  }
  return [...printed].filter((key) => key.startsWith(KEY_PREFIX)).map((key) => ({ key, line: '' }))
}

const messageOf = (error: unknown): string =>
  (error instanceof Error ? error.message : String(error)).replace(/\s+/g, ' ').trim()

/** Writes the handoff, asks the person whether to start a fresh lead, and returns the lead's one line. */
export async function actOnCompactionLimit(
  client: RuntimeClient,
  state: OrchestratorGameState,
  alert: GameLeadAlert,
  write: typeof writeGameHandoff = writeGameHandoff
): Promise<string> {
  // Why settle: a failed handoff must still reach the person and the lead.
  const path = await write(client, state).then(
    (one) => one.path ?? 'not saved, since this Orca host has no handoff store',
    () => null
  )
  const handoff =
    path === null ? 'Could not write the handoff: run orca game handoff.' : `Handoff: ${path}.`
  const asked = await client
    .call<{ question: { id: string } }>('game.ownerAsk', {
      ...gameBoardCaller(),
      question: `${alert.line} Start a fresh lead from its handoff?`,
      options: ['Yes, start a fresh lead', 'Not now'],
      ...(path === null ? {} : { context: `Handoff: ${path}` })
    })
    .then(
      ({ result }) => `Asked the person ${result.question.id} whether to start a fresh lead.`,
      (error: unknown) =>
        `Could not ask the person (${messageOf(error)}): ask with orca game ask-owner.`
    )
  // Why by hand: the one-step rotate-lead is not in Orca yet, so `auto` offers too.
  return `${alert.line} ${handoff} ${asked} On a yes, close this pane and run orca game lead --fresh in a new Claude Agent Teams tab.`
}

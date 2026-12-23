import type { RuntimeClient } from '../runtime-client'
import { gameBoardCaller } from './orchestrator-game-board-call'
import { writeGameHandoff } from './orchestrator-game-handoff'
import { leadRotationLineOf, requestLeadRotation } from './orchestrator-game-rotate-lead'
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

/**
 * The lead's line for a rotation; `rotated` once the old pane closes, `tookOver` also when a fresh lead
 * took over but text typed in the old pane keeps it open; `ownerTold` once the host told the person.
 */
type RotationLine = { line: string; rotated: boolean; tookOver: boolean; ownerTold: boolean }

// Why a failed request is a line, not a retry: it can fail after the new tab opened, and a retry opens another.
const rotationLineOf = (client: RuntimeClient): Promise<RotationLine> =>
  requestLeadRotation(client).then(
    (rotation) => ({
      line: leadRotationLineOf(rotation),
      rotated: rotation?.rotated === true,
      tookOver:
        rotation?.rotated === true || (rotation?.reason === 'unsent' && rotation.lead !== null),
      ownerTold: rotation?.rotated === false && rotation.ownerTold === true
    }),
    (error: unknown) => ({
      line: `Could not rotate the lead (${messageOf(error)}): run orca game rotate-lead.`,
      rotated: false,
      tookOver: false,
      ownerTold: false
    })
  )

export const FRESH_LEAD_YES = 'Yes, start a fresh lead'

/** What the limit step did: the lead's line, and the question whose yes rotates the lead. */
export type CompactionLimitAction = { line: string; question: string | null }

type Ask = { question: string; options: string[]; context?: string }

const ask = (client: RuntimeClient, one: Ask): Promise<{ id: string } | { error: string }> =>
  client.call<{ question: { id: string } }>('game.ownerAsk', { ...gameBoardCaller(), ...one }).then(
    ({ result }) => ({ id: result.question.id }),
    (error: unknown) => ({ error: messageOf(error) })
  )

/** Best effort: an older host has no decision trail, and a failed record must not hold the rotation. */
const recordDecision = (
  client: RuntimeClient,
  decision: string,
  path: string | null
): Promise<unknown> =>
  client
    .call('game.decisionAdd', {
      ...gameBoardCaller(),
      decision,
      ...(path === null ? {} : { evidence: `Handoff: ${path}` })
    })
    .catch(() => null)

/**
 * Writes the handoff, then under `offer` asks the person whether to start a fresh lead, and under
 * `auto` rotates at once with no question; only a failed rotation reaches the person's Inbox.
 */
export async function actOnCompactionLimit(
  client: RuntimeClient,
  state: OrchestratorGameState,
  alert: GameLeadAlert,
  write: typeof writeGameHandoff = writeGameHandoff
): Promise<CompactionLimitAction> {
  // Why settle: a failed handoff must still reach the person and the lead.
  const path = await write(client, state).then(
    (one) => one.path ?? 'not saved, since this Orca host has no handoff store',
    () => null
  )
  const handoff =
    path === null ? 'Could not write the handoff: run orca game handoff.' : `Handoff: ${path}.`
  const context = path === null ? {} : { context: `Handoff: ${path}` }
  if (state.lead?.freshLeadAtLimit === 'auto') {
    // Why an attempt, before the rotation: the fresh lead prints the latest decisions as it registers.
    await recordDecision(
      client,
      `${alert.line} Orca tries to start a fresh lead by itself, as freshLeadAtLimit is auto.`,
      path
    )
    const rotated = await rotationLineOf(client)
    // Why a second record: the trail must not read as a rotation that was refused or failed.
    if (!rotated.tookOver) {
      await recordDecision(client, `No fresh lead took over: ${rotated.line}`, path)
    }
    // Why only a failure asks: a rotation the person chose Automatic for needs no answer (ORCA-1809).
    if (!rotated.rotated && !rotated.ownerTold) {
      await ask(client, { question: `${alert.line} ${rotated.line}`, options: ['OK'], ...context })
    }
    return { line: `${alert.line} ${handoff} ${rotated.line}`, question: null }
  }
  const asked = await ask(client, {
    question: `${alert.line} Start a fresh lead from its handoff?`,
    options: [FRESH_LEAD_YES, 'Not now'],
    ...context
  })
  if ('error' in asked) {
    const line = `Could not ask the person (${asked.error}): ask with orca game ask-owner, and on a yes run orca game rotate-lead.`
    return { line: `${alert.line} ${handoff} ${line}`, question: null }
  }
  const line = `Asked the person ${asked.id} whether to start a fresh lead; on a yes this watch runs orca game rotate-lead.`
  return { line: `${alert.line} ${handoff} ${line}`, question: asked.id }
}

/** Rotates once the person picked yes; null while the question waits, and a line once it settled. */
export async function freshLeadAnswerOf(
  client: RuntimeClient,
  question: string
): Promise<string | null> {
  const { result } = await client.call<{
    question: { answer: { text: string } | null; withdrawn?: unknown }
  }>('game.ownerQuestion', { ...gameBoardCaller(), id: question })
  const answer = result.question.answer?.text
  if (answer === undefined) {
    return result.question.withdrawn ? '' : null
  }
  return answer === FRESH_LEAD_YES ? (await rotationLineOf(client)).line : ''
}

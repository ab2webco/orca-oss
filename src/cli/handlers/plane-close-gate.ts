import type { PlaneState } from '../../shared/plane-types'
import type { GameOwnerQuestion } from '../../shared/orchestrator-game-owner-questions'
import {
  isClosingStateGroup,
  ticketCloseBlockersOf,
  ticketCloseRefusalText,
  type TicketCloseBlocker
} from '../../shared/ticket-close-gate'
import { GAME_DECISION_EVIDENCE_MAX } from '../../shared/orchestrator-game-decisions'
import { optionalText, gameBoardCaller, readCallerGameState } from './orchestrator-game-board-call'
import { RuntimeClientError, type RuntimeClient } from '../runtime-client'

const errorText = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

async function openOwnerQuestions(client: RuntimeClient): Promise<GameOwnerQuestion[] | undefined> {
  try {
    const { result } = await client.call<{ questions: GameOwnerQuestion[] }>(
      'game.ownerQuestions',
      gameBoardCaller()
    )
    return result.questions
  } catch {
    // Why quiet: only a lead keeps owner questions, and a member's or older host's read refuses.
    return undefined
  }
}

async function recordOverride(
  client: RuntimeClient,
  ticket: string,
  state: PlaneState,
  reason: string,
  blockers: readonly TicketCloseBlocker[]
): Promise<void> {
  const evidence = blockers.map((one) => one.text).join('; ')
  try {
    await client.call('game.decisionAdd', {
      ...gameBoardCaller(),
      ticket,
      decision: `Moved ${ticket} to ${state.name} past the close gate`,
      why: reason,
      evidence: evidence.slice(0, GAME_DECISION_EVIDENCE_MAX)
    })
    console.error(`Close gate overridden for ${ticket}; recorded in the decision log: ${evidence}`)
  } catch (error) {
    console.error(
      `Close gate overridden for ${ticket} (${evidence}), but the decision log did not take it: ${errorText(error)}`
    )
  }
}

/** The `--force --reason` override, checked before any read so a half-given one costs nothing. */
export function closeGateReasonOf(flags: Map<string, string | boolean>): string | undefined {
  const force = flags.get('force') === true
  const reason = optionalText(flags, 'reason')
  if (force !== (reason !== undefined)) {
    throw new RuntimeClientError(
      'invalid_argument',
      'Pass --force and --reason "<why>" together to close a ticket past the close gate.'
    )
  }
  return reason
}

/**
 * Refuses a move into a Done or Cancelled group while the ticket has an open PR, a live member or a
 * pending wait, unless `--force --reason` says why; that reason goes to the decision log (ORCA-1667).
 */
export async function guardPlaneClose(
  client: RuntimeClient,
  ticket: string,
  state: PlaneState,
  reason: string | undefined
): Promise<void> {
  if (!isClosingStateGroup(state.group)) {
    return
  }
  let team
  try {
    team = (await readCallerGameState(client)).result
  } catch (error) {
    // Why allow: Plane moves outside a team must keep working, so say what went unchecked.
    console.error(
      `Close gate not checked for ${ticket}: the team could not be read (${errorText(error)}).`
    )
    return
  }
  const ownerQuestions = await openOwnerQuestions(client)
  const blockers = ticketCloseBlockersOf({ ...team, ownerQuestions }, ticket)
  if (blockers.length === 0) {
    return
  }
  if (reason === undefined) {
    throw new RuntimeClientError(
      'ticket_close_blocked',
      ticketCloseRefusalText(ticket, state.name, blockers)
    )
  }
  await recordOverride(client, ticket, state, reason, blockers)
}

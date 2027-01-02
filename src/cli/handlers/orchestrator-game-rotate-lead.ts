import type { CommandHandler } from '../dispatch'
import { RuntimeClientError, type RuntimeClient } from '../runtime-client'
import { gameBoardCaller } from './orchestrator-game-board-call'

/** `orca game rotate-lead` (ORCA-1338): a fresh lead in a new tab takes over, then this pane closes. */

export type GameLeadRotation = (
  | { rotated: true; lead: string; closed: string }
  | {
      rotated: false
      reason: 'unsent' | 'unreadable' | 'not-registered'
      lead: string | null
      /** From a host with ORCA-1607: why the new tab did not take over, and whether the person was told. */
      detail?: string
      ownerTold?: boolean
    }
) & {
  /** From a host with ORCA-1837: the account the fresh lead runs on, when not the outgoing lead's. */
  accountNote?: string
}

const BY_HAND = 'close this pane and run orca game lead --fresh in a new Claude Agent Teams tab'

export function leadRotationLineOf(rotation: GameLeadRotation | null): string {
  const line = rotationOutcomeLineOf(rotation)
  return rotation?.accountNote ? `${line} ${rotation.accountNote}` : line
}

function rotationOutcomeLineOf(rotation: GameLeadRotation | null): string {
  if (rotation === null) {
    return `This Orca host cannot rotate the lead in one step: ${BY_HAND}.`
  }
  if (rotation.rotated) {
    return `Rotated: the fresh lead ${rotation.lead} took over this project's Run, and Orca closes ${rotation.closed} in a few seconds.`
  }
  switch (rotation.reason) {
    case 'unsent':
      return rotation.lead
        ? `The fresh lead ${rotation.lead} took over, but this pane stays open: text is typed in its input box. Send or clear it, then close this pane.`
        : "Not rotated: text is typed in this lead's input box. Send or clear it, then run orca game rotate-lead again."
    case 'unreadable':
      return `Not rotated: Orca could not read this lead's pane, so it cannot tell whether text is typed in it. ${BY_HAND[0].toUpperCase()}${BY_HAND.slice(1)} once it is clear.`
    case 'not-registered': {
      const why = rotation.detail ?? 'did not become the lead within 2 minutes'
      const told =
        rotation.ownerTold === undefined
          ? ''
          : rotation.ownerTold
            ? ' The person has the same notice in the Inbox.'
            : ' Orca could not tell the person: tell them.'
      return `Not rotated: the new tab ${rotation.lead} ${why}, so Orca closed it and this lead keeps leading.${told}`
    }
  }
}

/** Asks the host to rotate; null from a host that has no rotate-lead. */
export async function requestLeadRotation(client: RuntimeClient): Promise<GameLeadRotation | null> {
  // Why the long wait: the host answers once the new tab registered, up to two minutes.
  return client
    .call<GameLeadRotation>('game.rotateLead', gameBoardCaller(), { timeoutMs: 180_000 })
    .then(({ result }) => result)
    .catch((error: unknown) => {
      if (error instanceof RuntimeClientError && error.code === 'method_not_found') {
        return null
      }
      throw error
    })
}

export const ORCHESTRATOR_GAME_ROTATE_LEAD_HANDLERS: Record<string, CommandHandler> = {
  'game rotate-lead': async ({ client, json }) => {
    const rotation = await requestLeadRotation(client)
    console.log(json ? JSON.stringify({ rotation }, null, 2) : leadRotationLineOf(rotation))
  }
}

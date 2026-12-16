import type { GameEvent } from './orchestrator-game-events'

/** How a launch reports an agent that stopped on a startup prompt (describeAgentStartupBlocked). */
export const AGENT_STARTUP_BLOCKED_PREFIX = 'Agent startup blocked'

export type GameHostStartBlock = { host: string; at: string; ticket: string | null; text: string }

// Why lead only: the lead's launch posts start events; a member's own post must not steer placement.
const isStartEvent = (event: GameEvent): boolean =>
  event.by === 'lead' && (event.kind === 'claimed' || event.kind === 'failed')

/**
 * Each paired host whose latest member start stopped at agent startup; a later start there that went
 * through clears it, so placement stops sending members to a host that stalls them all (ORCA-1798).
 */
export function gameHostStartBlocksOf(
  events: readonly GameEvent[]
): Map<string, GameHostStartBlock> {
  const latest = new Map<string, GameEvent>()
  for (const event of events) {
    if (!event.host || !isStartEvent(event)) {
      continue
    }
    const seen = latest.get(event.host)
    if (!seen || Date.parse(event.at) >= Date.parse(seen.at)) {
      latest.set(event.host, event)
    }
  }
  const blocks = new Map<string, GameHostStartBlock>()
  for (const [host, event] of latest) {
    if (event.kind === 'failed' && event.text?.includes(AGENT_STARTUP_BLOCKED_PREFIX)) {
      blocks.set(host, { host, at: event.at, ticket: event.ticket, text: event.text })
    }
  }
  return blocks
}

/** Why a start on `host` should not go there yet, or null when its last start did not stop at agent startup. */
export function gameHostStartBlockRefusalOf(
  blocks: ReadonlyMap<string, GameHostStartBlock>,
  host: string | null,
  ticket: string
): string | null {
  const block = host === null ? undefined : blocks.get(host)
  if (!block) {
    return null
  }
  const reason = block.text
    .slice(block.text.indexOf(AGENT_STARTUP_BLOCKED_PREFIX))
    .split('\n')[0]!
    .trim()
  const sentence = /[.!?]$/.test(reason) ? reason : `${reason}.`
  return `${block.host}'s last member start${block.ticket ? ` (${block.ticket})` : ''} stopped at agent startup at ${block.at}: ${sentence} Fix that on ${block.host}, then start ${ticket} there with --past-start-block "<why>", or on another host.`
}

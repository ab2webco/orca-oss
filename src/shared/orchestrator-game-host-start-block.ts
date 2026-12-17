import type { GameEvent } from './orchestrator-game-events'

/** How a launch reports an agent that stopped on a startup prompt (describeAgentStartupBlocked). */
export const AGENT_STARTUP_BLOCKED_PREFIX = 'Agent startup blocked'

/** How long a stalled start keeps placement off its host; a host fixed by hand comes back by itself after it. */
export const GAME_HOST_START_BLOCK_TTL_MS = 30 * 60_000

export type GameHostStartBlock = {
  host: string
  at: string
  expiresAt: string
  ticket: string | null
  text: string
}

// Why lead only: the lead's launch posts start events; a member's own post must not steer placement.
const isStartEvent = (event: GameEvent): boolean =>
  event.by === 'lead' &&
  // Why `[ready]`: a queued or outcome_unknown claim has not reached the agent, so it proves nothing about the host.
  ((event.kind === 'claimed' && event.text?.includes('[ready]') === true) ||
    (event.kind === 'failed' && event.text?.includes(AGENT_STARTUP_BLOCKED_PREFIX) === true))

/**
 * Each paired host whose latest member start stopped at agent startup, for 30 minutes; a later start
 * there that reached ready clears it, so placement stops sending members to a host that stalls them all (ORCA-1798).
 */
export function gameHostStartBlocksOf(
  events: readonly GameEvent[],
  now: number = Date.now()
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
    const expires = Date.parse(event.at) + GAME_HOST_START_BLOCK_TTL_MS
    if (event.kind === 'failed' && expires > now) {
      const expiresAt = new Date(expires).toISOString()
      blocks.set(host, {
        host,
        at: event.at,
        expiresAt,
        ticket: event.ticket,
        text: event.text ?? ''
      })
    }
  }
  return blocks
}

const stallOf = (block: GameHostStartBlock): string => {
  const reason = block.text
    .slice(block.text.indexOf(AGENT_STARTUP_BLOCKED_PREFIX))
    .split('\n')[0]!
    .trim()
  return /[.!?]$/.test(reason) ? reason : `${reason}.`
}

const lastStartOf = (block: GameHostStartBlock): string =>
  `${block.host}'s last member start${block.ticket ? ` (${block.ticket})` : ''} stopped at agent startup at ${block.at}`

const liftsOf = (block: GameHostStartBlock): string =>
  `until ${block.expiresAt} or a start on ${block.host} reaches ready`

/** Why placement passed over a blocked host: which one, why and until when. */
export function gameHostStartBlockSkipOf(block: GameHostStartBlock): string {
  return `${lastStartOf(block)} (${stallOf(block)}), skipped ${liftsOf(block)}`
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
  return `${lastStartOf(block)}: ${stallOf(block)} The block lasts ${liftsOf(block)}. Fix that on ${block.host}, then start ${ticket} there with --past-start-block "<why>", or on another host.`
}

import type { EngineInterface } from 'claude-code'

import type { GameState } from '../types'

// The host saves a member's perfect merge as a credit the Team panel spends (ORCA-1053); the
// terminal no longer offers or cheers one, and only hands the host what the old countdown kept.

/** What the old 15-second countdown offered; read-only now, and paid once by the host. */
export const ARCADE_OFFERS_KEY = 'arcade-offers'
export const ARCADE_OFFERS_MIGRATED_KEY = 'arcade-offers-migrated'

export const arcadeOffersOf = (stored: unknown): string[] =>
  Array.isArray(stored) ? stored.filter((one): one is string => typeof one === 'string') : []

// Module state: one try per session, so an Orca too old to take them is not asked every poll.
let isMigrationTried = false

/**
 * Sends the offers the old countdown kept to the host once, which pays each as a saved play. Only a
 * confirmed answer marks them sent; an older Orca, or none at all, leaves them for a later session.
 */
export async function migrateKeptArcadeOffers(
  $: EngineInterface,
  next: GameState,
  send: (offers: readonly string[]) => Promise<boolean>
): Promise<void> {
  if (isMigrationTried || next.role === 'member') {
    return
  }
  isMigrationTried = true
  if ((await $.store.get(ARCADE_OFFERS_MIGRATED_KEY).catch(() => undefined)) === true) {
    return
  }
  const offers = arcadeOffersOf(await $.store.get(ARCADE_OFFERS_KEY).catch(() => undefined))
  if (offers.length > 0 && (await send(offers))) {
    await $.store.set(ARCADE_OFFERS_MIGRATED_KEY, true).catch(() => undefined)
  }
}

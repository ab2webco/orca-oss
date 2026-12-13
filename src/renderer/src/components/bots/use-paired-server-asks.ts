// ORCA-1718 stand-in: our build has no paired-server asks, so no bot or host holds one.
import type { Bot } from '../../../../shared/bot-types'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'
import type { PairedServerAskCard } from '../../../../shared/rpc-contract/paired-server-asks-params'

const NO_CARDS: readonly PairedServerAskCard[] = []

export function usePairedServerAsks(_bot: Bot | null): readonly PairedServerAskCard[] {
  return NO_CARDS
}

export function useHeldPairedServerAsk(
  _messageId: string | undefined,
  _hostId: ExecutionHostId | null
): boolean {
  return false
}

export type HeldPairedServerAskState = 'unknown' | 'held' | 'delivered'

export function useHeldPairedServerAskState(
  _messageId: string | undefined,
  _hostId: ExecutionHostId | null
): HeldPairedServerAskState {
  return 'unknown'
}

const NO_CARDS_BY_HOST: ReadonlyMap<ExecutionHostId, readonly PairedServerAskCard[]> = new Map()

export function usePairedServerCardsForHosts(
  _hostIds: readonly ExecutionHostId[]
): ReadonlyMap<ExecutionHostId, readonly PairedServerAskCard[]> {
  return NO_CARDS_BY_HOST
}

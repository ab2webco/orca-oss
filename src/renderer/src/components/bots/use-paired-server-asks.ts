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

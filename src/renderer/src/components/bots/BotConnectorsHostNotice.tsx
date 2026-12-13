// ORCA-1718 stand-in: our build has no server bots, so no server has a notice to show.
import type { BotHostConnectorStatus } from '@/lib/bot-catalog-snapshot'
import type { Bot } from '../../../../shared/bot-types'
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'
import type { OrcaAccountServerStatus } from '../../../../shared/orca-account-server-sign-in'

/** What the notice says for a server bot; null says nothing. */
export type BotHostNoticeState =
  | { kind: 'signed-out'; linkedTo: { email: string | null } | null }
  | { kind: 'lapsed'; email: string | null }
  | { kind: 'unreachable' }
  | { kind: 'cant-save'; reason: string }
  | { kind: 'update-needed' }
  | { kind: 'unread' }
  | { kind: 'unconfigured' }
  | null

const NO_NOTICE = { state: null, account: null, connector: undefined } as const

/** A server's notice state and the account it read: none on our build. */
export function useServerNoticeState(
  _hostId: ExecutionHostId,
  _bot: Bot | null
): {
  state: BotHostNoticeState
  account: OrcaAccountServerStatus | null
  connector: BotHostConnectorStatus | undefined
} {
  return NO_NOTICE
}

export function BotConnectorsHostNotice(_props: { bot: Bot }): React.JSX.Element | null {
  return null
}

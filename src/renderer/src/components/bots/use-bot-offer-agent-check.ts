// ORCA-1718 stand-in: our build's hosts answer no bot agent choices, so an asked agent reads as not checked.
import type { ExecutionHostId } from '../../../../shared/execution-host/execution-host'
import type { BotAgent } from '../../../../shared/bot-types'
import type { ChatUnavailableReason } from '../../../../shared/agent-launch/picker/agent-launch-picker-rows'

export type BotOfferAgentAvailability =
  | { kind: 'checking' }
  | { kind: 'ready' }
  | { kind: 'unavailable'; reason: ChatUnavailableReason | 'off' }

const READY: BotOfferAgentAvailability = { kind: 'ready' }
const NOT_CHECKED: BotOfferAgentAvailability = { kind: 'unavailable', reason: 'check-failed' }
const NOTHING_TO_ASK = (): void => {}

export function useBotOfferAgentCheck(
  _hostId: ExecutionHostId,
  agent: BotAgent | null
): { check: BotOfferAgentAvailability; recheck: () => void } {
  return { check: agent ? NOT_CHECKED : READY, recheck: NOTHING_TO_ASK }
}

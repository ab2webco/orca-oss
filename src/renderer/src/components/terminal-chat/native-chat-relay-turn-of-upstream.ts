import type { NativeChatMessage as UpstreamNativeChatMessage } from '../../../../shared/native-chat/native-chat-types'
import type { NativeChatMessage } from '../../../../shared/native-chat-types'
import {
  nativeChatRelayTurnOf,
  type NativeChatRelayTurn
} from '../../../../shared/native-chat-relay-turns'

/** Main's relay fold for upstream's message rows; upstream's turns carry no origin, so the text decides (ORCA-1687). */
export function nativeChatRelayTurnOfUpstream(
  message: UpstreamNativeChatMessage
): NativeChatRelayTurn | null {
  if (message.role !== 'user') {
    return null
  }
  // Why the cast: both shapes share role and text blocks, which is all the fold reads without an origin.
  return nativeChatRelayTurnOf(message as unknown as NativeChatMessage)
}

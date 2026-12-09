import type { PtyStartupReplyDelivery } from './pty-startup-reply-delivery'
import {
  extractOnlyTerminalQueryReplies,
  needsCookedEchoSafeQueryReply
} from './terminal-query-reply'

/**
 * True when `delivery` wrote the WHOLE payload.
 *
 * Only a payload made entirely of cooked-echo-risk replies is taken. Those are what a
 * program sits blocked on, so they bypass the host's startup input gate. Everything
 * else — CPR, DA, and any mixed reply payload — stays on the host's own path and is
 * written there in call order, which is what keeps a CPR from passing the daemon's
 * post-ready flush gate and splicing into the buffered startup command. Those replies
 * still get their echo armed here, because a program that queries before its raw switch
 * has the tty echo them too (ORCA-537).
 *
 * Ordering needs no machinery here: every reply is written the moment it is accepted, so
 * the pty sees them in the order the caller produced them.
 */
export function deliverTerminalQueryReplyPayload(
  data: string,
  delivery: Pick<PtyStartupReplyDelivery, 'answer' | 'expectEcho'>
): boolean {
  const replies = extractOnlyTerminalQueryReplies(data)
  if (!replies) {
    return false
  }
  if (!replies.every(needsCookedEchoSafeQueryReply)) {
    for (const reply of replies) {
      delivery.expectEcho(reply)
    }
    return false
  }
  let accepted = false
  for (const reply of replies) {
    accepted = delivery.answer(reply) || accepted
  }
  return accepted
}

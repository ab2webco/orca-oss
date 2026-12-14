// ORCA-1718 stand-in: upstream's wording for bot agents and errors, less the refusals of bot features our build lacks.
import {
  botFailure,
  botFailureText,
  readBotFailure,
  type BotFailure
} from '../../../../shared/bots/bot-failure-copy'
import { getAgentLabel } from '@/lib/agent-catalog/agent-catalog'
import { translate } from '@/i18n/i18n'
import type { TerminalAgent } from '../../../../shared/agent-status/identity/terminal-agent'
import {
  agentSessionRefusalFailure,
  readAgentSessionErrorRefusal
} from '../../../../shared/agent-session/failures/agent-session-write-failure'
import { agentSessionStartRefusalParts } from '../../../../shared/agent-session/failures/agent-session-refusal-notice'
import { agentSessionWriteNoticeText } from '@/components/native-chat/messages/notices/agent-session-write-notice-text'
import { structuredAgentSessionTargetPlace } from '@/components/native-chat/pane/ownership/use-structured-agent-session-host-label'
import { RuntimeRpcCallError } from '@/runtime/rpc/calls/runtime-rpc-result'
import { useAppStore } from '@/store'
import type { AgentSessionRefusalReference } from '../../../../shared/agent-session/failures/agent-session-wire-refusals'

/** Bots name their agent as the product does ("Claude Code"); the shared catalog's "Claude" stays app-wide. */
export function botAgentLabel(agent: TerminalAgent): string {
  return agent === 'claude'
    ? translate('bots.new.agentClaude', 'Claude Code')
    : getAgentLabel(agent)
}

/** A bot chat its agent refused, as native chat words it. Its host calls itself this computer, so
 *  `hostName` names the runtime the bot runs on as this reader does. */
export function botRefusalText(refusal: AgentSessionRefusalReference, hostName?: string): string {
  return agentSessionWriteNoticeText(
    agentSessionStartRefusalParts(agentSessionRefusalFailure(refusal), hostName ? { hostName } : {})
  )
}

/** The bot failure code the host sent with an error; null when it sent none. */
export function botFailureOf(error: unknown): BotFailure | null {
  const data = error instanceof RuntimeRpcCallError ? error.response.error.data : undefined
  const failure = readBotFailure(
    typeof data === 'object' && data !== null && 'botFailure' in data ? data.botFailure : undefined
  )
  // Hosts from before the code sent only items_read_only.
  return (
    failure ??
    (error instanceof RuntimeRpcCallError && error.code === 'items_read_only'
      ? botFailure('itemsReadOnly')
      : null)
  )
}

/** A bot failure the host sent by code, in this reader's language; null when it sent none. */
export function botFailureMessage(error: unknown): string | null {
  const failure = botFailureOf(error)
  return failure ? botFailureText(failure, translate) : null
}

// A sentence for people: capital first, end punctuation, and no snake_case code inside.
const HOST_SENTENCE = /^[A-Z][^\n]*\s[^\n]*[.!?]$/
const CODE_TOKEN = /\b[a-z0-9]+_[a-z0-9_]+\b/

/** An invalid_argument refusal the host worded for people: its reason beats a generic retry. */
function hostSentenceOf(error: unknown): string | null {
  if (!(error instanceof RuntimeRpcCallError) || error.code !== 'invalid_argument') {
    return null
  }
  const text = error.message.trim()
  // A paired server's words call itself "this computer", which here would mean the Mac.
  const remote = error.target?.kind === 'environment' && /this computer/i.test(text)
  return HOST_SENTENCE.test(text) && !CODE_TOKEN.test(text) && !remote ? text : null
}

export function botErrorMessage(error: unknown): string {
  const coded = botFailureMessage(error)
  if (coded) {
    return coded
  }
  // Runtime errors carry the controller's code as their message.
  if (error instanceof Error && error.message === 'bot_name_taken') {
    return translate('bots.errors.nameTaken', 'Another bot already has that name.')
  }
  if (error instanceof Error && error.message === 'bot_folder_not_owned') {
    return translate('bots.errors.folderNotOwned', "Couldn't verify this bot's folder.")
  }
  const refusal = readAgentSessionErrorRefusal(error)
  if (refusal) {
    const host = error instanceof RuntimeRpcCallError ? error.target : undefined
    return botRefusalText(
      refusal,
      host && structuredAgentSessionTargetPlace(useAppStore.getState(), host, translate)
    )
  }
  const reason = hostSentenceOf(error)
  if (reason) {
    return reason
  }
  return translate('bots.errors.generic', 'Something went wrong. Try again.')
}

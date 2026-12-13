import { isNoiseMessage } from './native-chat-noise'
import { isOrcaDispatchStatusPrompt, orcaDispatchTaskBodyOf } from './orca-dispatch-status-prompt'
import { isTextBlock, type NativeChatMessage } from './native-chat-types'

/**
 * A user-role turn that Orca, a plugin or a background task started, not the person (ORCA-1687).
 * Chat shows it as one collapsed row so the person's and the agent's messages read as the conversation.
 */
export type NativeChatRelayTurn = {
  kind: 'plugin' | 'dispatch-brief' | 'background-task' | 'system'
  /** The plugin's name, or the origin Claude recorded for a `system` turn. */
  source: string | null
  /** One line for the collapsed row. */
  summary: string
  /** The turn's text, shown when the row is opened. */
  body: string
  /** How a `background-task` ended, from its `<status>`; null when the notice names none. */
  taskStatus?: NativeChatTaskStatus | null
}

export type NativeChatTaskStatus = 'completed' | 'failed' | 'killed'

// Why exact shapes: Claude Code wraps a plugin's prompt this way; anything looser could fold a person's message.
const PLUGIN_WRAPPER = /^The ([\w.@/-]{1,80}) plugin sent a message:\r?\n/
const PLUGIN_WRAPPER_TAIL =
  /\n\nThis is how Claude Code surfaces a prompt a plugin submits between turns\b[\s\S]*$/
const TASK_NOTIFICATION_OPEN = '<task-notification>'
const TASK_STATUS = /<status>\s*(completed|failed|killed)\s*<\/status>/
const TASK_SUMMARY = /<summary>([\s\S]{0,400}?)<\/summary>/
// Why: the lead watch hands its `alert`/`report` lines after a preamble; they are what the row should name.
const WATCH_LINE = /^(?:alert|report) /
const SUMMARY_MAX = 160

function textOf(message: NativeChatMessage): string {
  return message.blocks
    .filter(isTextBlock)
    .map((block) => block.text)
    .join('')
    .trim()
}

function oneLine(text: string): string {
  const line = text.replace(/\s+/g, ' ').trim()
  return line.length > SUMMARY_MAX ? `${line.slice(0, SUMMARY_MAX - 1)}…` : line
}

function firstLine(text: string): string {
  return oneLine(text.split(/\r?\n/).find((line) => line.trim() !== '') ?? '')
}

function pluginSummary(body: string): string {
  const lines = body.split(/\r?\n/).filter((line) => WATCH_LINE.test(line.trim()))
  if (lines.length === 0) {
    return firstLine(body)
  }
  const first = oneLine(lines[0])
  return lines.length === 1 ? first : `${first} (+${lines.length - 1})`
}

function pluginTurn(text: string, name: string | null): NativeChatRelayTurn {
  const wrapper = PLUGIN_WRAPPER.exec(text)
  const body = (wrapper ? text.slice(wrapper[0].length) : text).replace(PLUGIN_WRAPPER_TAIL, '')
  return {
    kind: 'plugin',
    source: name ?? wrapper?.[1] ?? null,
    summary: pluginSummary(body),
    body: body.trim()
  }
}

function backgroundTaskTurn(text: string): NativeChatRelayTurn {
  const summary = TASK_SUMMARY.exec(text)?.[1]
  return {
    kind: 'background-task',
    source: null,
    summary: summary ? oneLine(summary) : firstLine(text),
    body: text,
    taskStatus: (TASK_STATUS.exec(text)?.[1] as NativeChatTaskStatus | undefined) ?? null
  }
}

/** The relay a user-role turn is, or null when the person wrote it. */
export function nativeChatRelayTurnOf(message: NativeChatMessage): NativeChatRelayTurn | null {
  if (message.role !== 'user') {
    return null
  }
  if (message.blocks.some((block) => block.type === 'tool-call' || block.type === 'tool-result')) {
    return null
  }
  const text = textOf(message)
  if (!text) {
    return null
  }
  // Why first: Orca pastes the brief into the PTY, so Claude records it as a human turn.
  if (isOrcaDispatchStatusPrompt(text)) {
    return {
      kind: 'dispatch-brief',
      source: null,
      summary: oneLine(orcaDispatchTaskBodyOf(text) ?? firstLine(text)),
      body: text
    }
  }
  const origin = message.origin
  if (origin?.kind === 'human') {
    return null
  }
  if (origin?.kind === 'plugin') {
    return pluginTurn(text, origin.name ?? null)
  }
  if (origin?.kind === 'task-notification') {
    return backgroundTaskTurn(text)
  }
  if (origin) {
    // Why: a turn Claude says no person started is still not the person's; noise stays hidden.
    return isNoiseMessage(message)
      ? null
      : { kind: 'system', source: origin.name ?? origin.kind, summary: firstLine(text), body: text }
  }
  // Why text: hook-sourced turns and older hosts carry no origin.
  if (PLUGIN_WRAPPER.test(text)) {
    return pluginTurn(text, null)
  }
  if (text.startsWith(TASK_NOTIFICATION_OPEN)) {
    return backgroundTaskTurn(text)
  }
  return null
}

/** The turns chat shows: harness noise stays out, Orca's and plugins' relays stay in as rows. */
export function visibleNativeChatMessages(
  messages: readonly NativeChatMessage[]
): NativeChatMessage[] {
  return messages.filter((message) => !isNoiseMessage(message) || nativeChatRelayTurnOf(message))
}

import {
  CLAUDE_MODEL_PICKER_COMMAND,
  switchClaudeModelForSession
} from './claude-model-session-switch'
import {
  claudeModelRpcDriver,
  readPaneScreen,
  GAME_STEER_TIMING,
  type GameSteerCall,
  type GameSteerTiming
} from './claude-model-rpc-driver'
import {
  claudePickerVersionMismatchOf,
  claudeSteerModelOf,
  isClaudePickerEffort
} from './claude-model-steer-target'
import type { RuntimeTerminalSend } from './runtime-types'

export type GameSteerVerb = 'say' | 'interrupt' | 'model'

/** What the member's agent is doing, as far as steering it goes. */
export type GameSteerState = 'working' | 'waiting' | 'idle' | 'limited' | 'gone'

/** The member `game say`, `interrupt` and `model` act on, from the CLI's fleet row or the card. */
export type GameSteerSubject = {
  state: GameSteerState
  agentType: string | null
  terminalHandle: string | null
}

export type GameSteerRequest =
  | { verb: 'say'; text: string }
  | { verb: 'interrupt' }
  | { verb: 'model'; model: string; effort: string | null }

export type GameSteerReason =
  | 'no-terminal'
  | 'gone'
  | 'limited'
  | 'waiting'
  | 'working'
  | 'not-working'
  | 'not-claude'
  | 'bad-model'
  | 'bad-effort'
  | 'empty'
  | 'refused'
  | 'no-picker'
  | 'no-session-key'
  | 'unreachable'
  | 'version'

export type GameSteerOutcome =
  | { verb: GameSteerVerb; done: true; queuedInAsk?: true }
  | { verb: GameSteerVerb; done: false; reason: GameSteerReason; detail?: string }

/** Raw Esc: Claude and Codex end the turn on it and keep the session; Ctrl-C twice would quit. */
export const GAME_STEER_INTERRUPT_KEY = '\u001b'

/** Why the request is refused before anything is sent; null when it may go. */
export function gameSteerRefusalOf(
  subject: GameSteerSubject,
  request: GameSteerRequest
): GameSteerReason | null {
  if (request.verb === 'say' && !request.text.trim()) {
    return 'empty'
  }
  if (request.verb === 'model') {
    if (subject.agentType !== 'claude') {
      return 'not-claude'
    }
    if (!claudeSteerModelOf(request.model)) {
      return 'bad-model'
    }
    if (request.effort !== null && !isClaudePickerEffort(request.effort)) {
      return 'bad-effort'
    }
  }
  if (subject.state === 'gone') {
    return 'gone'
  }
  if (!subject.terminalHandle) {
    return 'no-terminal'
  }
  if (request.verb === 'interrupt') {
    return subject.state === 'working' ? null : 'not-working'
  }
  // Why: typed text would answer the question or dialog the member waits on.
  if (subject.state === 'waiting') {
    return 'waiting'
  }
  if (request.verb === 'say') {
    return subject.state === 'limited' ? 'limited' : null
  }
  // Why: `/model` typed mid-turn is queued as a prompt, so the picker never opens to steer.
  return subject.state === 'working' ? 'working' : null
}

/** Says, interrupts or switches the model of one member over `call`, bound to its pane's runtime. */
export async function runGameSteer(
  call: GameSteerCall,
  subject: GameSteerSubject,
  request: GameSteerRequest,
  client: { id: string; type: 'desktop' },
  timing: GameSteerTiming = GAME_STEER_TIMING
): Promise<GameSteerOutcome> {
  const refused = gameSteerRefusalOf(subject, request)
  const terminal = subject.terminalHandle
  if (refused || !terminal) {
    return { verb: request.verb, done: false, reason: refused ?? 'no-terminal' }
  }
  if (request.verb === 'model') {
    return switchMemberModel(call, terminal, request, client, timing)
  }
  const { send } = await call<{ send: RuntimeTerminalSend }>(
    'terminal.send',
    request.verb === 'say'
      ? // Why agentPrompt: a raw `text\r` races the composer and can leave the prompt unsent (ORCA-437).
        { terminal, text: request.text, enter: true, agentPrompt: true, client }
      : { terminal, text: GAME_STEER_INTERRUPT_KEY, client }
  )
  if (!send.accepted) {
    return {
      verb: request.verb,
      done: false,
      reason: 'refused',
      ...(send.refusedReason ? { detail: send.refusedReason } : {})
    }
  }
  return send.blockedInAsk
    ? { verb: request.verb, done: true, queuedInAsk: true }
    : { verb: request.verb, done: true }
}

async function switchMemberModel(
  call: GameSteerCall,
  terminal: string,
  request: Extract<GameSteerRequest, { verb: 'model' }>,
  client: { id: string; type: 'desktop' },
  timing: GameSteerTiming
): Promise<GameSteerOutcome> {
  const model = claudeSteerModelOf(request.model)!
  const driver = claudeModelRpcDriver(call, terminal, client, timing)
  // Why typed raw, then Enter once it shows: an agent prompt would renew a completed dispatch as
  // a lead's follow-up, and a raw `text\r` races the composer (ORCA-437).
  const { send } = await call<{ send: RuntimeTerminalSend }>('terminal.send', {
    terminal,
    text: CLAUDE_MODEL_PICKER_COMMAND,
    client
  })
  if (!send.accepted) {
    return {
      verb: 'model',
      done: false,
      reason: 'refused',
      ...(send.refusedReason ? { detail: send.refusedReason } : {})
    }
  }
  await driver.settle()
  await driver.press('\r')
  await driver.waitForPicker()
  const served = claudePickerVersionMismatchOf(await readPaneScreen(call, terminal), model)
  if (served) {
    // Why Esc: a picker left open waits for an Enter, which would save the account default.
    await driver.press(GAME_STEER_INTERRUPT_KEY)
    return { verb: 'model', done: false, reason: 'version', detail: served }
  }
  const outcome = await switchClaudeModelForSession(driver, {
    model: { id: model.id, label: model.label },
    effort: request.effort
  })
  return outcome === 'switched'
    ? { verb: 'model', done: true }
    : { verb: 'model', done: false, reason: outcome }
}

/** One line for each outcome, as the CLI prints it after the member's name. */
export function gameSteerOutcomeText(outcome: GameSteerOutcome, request: GameSteerRequest): string {
  if (outcome.done) {
    if (request.verb === 'say') {
      return outcome.queuedInAsk
        ? 'sent; it waits in an orchestration ask, so the text sits in its input until that returns'
        : 'sent'
    }
    if (request.verb === 'interrupt') {
      return 'interrupted with one Esc; its session stays open'
    }
    const effort = request.effort ? ` at ${request.effort} effort` : ''
    return `switched to ${request.model}${effort} for this session; the account default is unchanged`
  }
  const detail = outcome.detail
  switch (outcome.reason) {
    case 'no-terminal':
      return 'not sent: it has no terminal Orca can reach'
    case 'gone':
      return 'not sent: its agent is not running (finished, asleep, paused or gone)'
    case 'limited':
      return 'not sent: its account hit its usage limit; `orca game move` it first'
    case 'waiting':
      return 'not sent: it waits on a question or dialog; answer that first'
    case 'working':
      return 'not switched: it is mid-turn; `orca game interrupt` it first or wait for its turn to end'
    case 'not-working':
      return 'nothing to interrupt: it is not working; nothing was sent'
    case 'not-claude':
      return 'not switched: only a Claude member switches model here; change a Codex member in its terminal'
    case 'bad-model':
      return 'not switched: name a Claude model id (claude-opus-5-5) or alias (opus, sonnet, haiku, fable, default)'
    case 'bad-effort':
      return 'not switched: effort is one of low, medium, high, xhigh, max'
    case 'empty':
      return 'not sent: the message is empty'
    case 'refused':
      return `not sent: its terminal refused the input${detail ? ` (${detail})` : ''}`
    case 'no-picker':
      return "not switched: Claude's /model menu did not open; open its terminal to check"
    case 'no-session-key':
      return 'not switched: its Claude Code saves a /model pick as the account default; update Claude Code'
    case 'unreachable':
      return "not switched: that model or effort is not in its Claude's /model menu"
    case 'version':
      return `not switched: its /model menu serves version ${detail ?? 'another'} of that family, not the one asked for`
  }
}

import { translate } from '@/i18n/i18n'
import type { GameSteerOutcome, GameSteerReason } from '../../../../shared/orchestrator-game-steer'

const REASON_TEXT: Record<GameSteerReason, () => string> = {
  'no-terminal': () =>
    translate('teamPanel.steer.reason.noTerminal', 'Orca cannot reach its terminal.'),
  gone: () => translate('teamPanel.steer.reason.gone', 'Its agent is not running.'),
  limited: () =>
    translate('teamPanel.steer.reason.limited', 'Its account hit its usage limit; move it first.'),
  waiting: () =>
    translate(
      'teamPanel.steer.reason.waiting',
      'It waits on a question or dialog; answer that first.'
    ),
  working: () =>
    translate('teamPanel.steer.reason.working', 'It is mid-turn; interrupt it first or wait.'),
  'not-working': () =>
    translate('teamPanel.steer.reason.notWorking', 'It is not working; nothing to interrupt.'),
  'not-claude': () =>
    translate(
      'teamPanel.steer.reason.notClaude',
      'Only a Claude member switches model here; use its terminal.'
    ),
  'bad-model': () => translate('teamPanel.steer.reason.badModel', 'That is not a Claude model.'),
  'bad-effort': () => translate('teamPanel.steer.reason.badEffort', 'That is not an effort level.'),
  empty: () => translate('teamPanel.steer.reason.empty', 'Write a message first.'),
  refused: () => translate('teamPanel.steer.reason.refused', 'Its terminal refused the input.'),
  'no-picker': () =>
    translate(
      'teamPanel.steer.reason.noPicker',
      "Claude's /model menu did not open; open its terminal to check."
    ),
  'no-session-key': () =>
    translate(
      'teamPanel.steer.reason.noSessionKey',
      'Its Claude Code would save the pick as the account default; update Claude Code.'
    ),
  unreachable: () =>
    translate(
      'teamPanel.steer.reason.unreachable',
      "That model is not in its Claude's /model menu."
    ),
  version: () =>
    translate('teamPanel.steer.reason.version', 'Its /model menu serves another version.'),
  unconfirmed: () =>
    translate(
      'teamPanel.steer.reason.unconfirmed',
      'Orca cannot tell whether it is mid-turn; interrupt it first.'
    ),
  draft: () =>
    translate(
      'teamPanel.steer.reason.draft',
      'Its prompt holds a draft; clear it in its terminal first.'
    ),
  'no-screen': () =>
    translate(
      'teamPanel.steer.reason.noScreen',
      "Its host's Orca cannot read the screen; update it."
    ),
  'no-prompt': () =>
    translate(
      'teamPanel.steer.reason.noPrompt',
      'Its screen shows no prompt line; open its terminal to check.'
    )
}

/** What the card's steering line says after a Send, an Interrupt or a model pick. */
export function teamSteerOutcomeText(outcome: GameSteerOutcome, modelLabel?: string): string {
  if (!outcome.done) {
    return REASON_TEXT[outcome.reason]()
  }
  if (outcome.verb === 'say') {
    return translate('teamPanel.steer.sent', 'Sent.')
  }
  if (outcome.verb === 'interrupt') {
    return translate('teamPanel.steer.interrupted', 'Interrupted; its session stays open.')
  }
  return translate('teamPanel.steer.switched', 'Switched to {{model}} for this session.', {
    model: modelLabel ?? ''
  })
}

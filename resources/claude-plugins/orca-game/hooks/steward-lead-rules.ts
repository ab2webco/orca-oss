import type { StewardLeadPhase, StewardToolCall } from './steward-rules'

// The steward in the lead pane (ORCA-1606): the lead watches its members, reviews what they send
// and decides what happens next. Pure, so specs pin which call is which.

export type StewardLeadMomentReason = 'lead-watch' | 'lead-review' | 'lead-decide' | 'person'
export type StewardLeadMoment = { phase: StewardLeadPhase; reason: StewardLeadMomentReason }

// Why no CLI name: the lead may run `orca`, `orca-dev` or a quoted absolute path.
const DECIDE_COMMAND =
  /\b(?:game (?:launch|wave|plan|merge|queue|drop|stop|push|adopt|sweep|rotate-lead|handoff)|gh pr merge|orchestration (?:reply|send|ask))\b/
const REVIEW_COMMAND =
  /\b(?:gh pr (?:diff|view|review)|git (?:diff|show|log)|game (?:triage|codex-review|review|steward-log|steward-report))\b/
const WATCH_COMMAND =
  /\b(?:game (?:watch|state|fleet)|orchestration (?:check|wait|inbox)|gh pr checks|gh run (?:watch|view|list))\b/
const DECIDE_TOOLS: ReadonlySet<string> = new Set(['AskUserQuestion', 'ExitPlanMode'])
const WATCH_TOOLS: ReadonlySet<string> = new Set(['Monitor'])

const moved = (
  current: StewardLeadPhase | null,
  phase: StewardLeadPhase,
  reason: StewardLeadMomentReason
): StewardLeadMoment | null => (current === phase ? null : { phase, reason })

/** A main tool call the lead just made: a moment when it moves the lead to another phase. */
export function stewardLeadMomentOf(
  current: StewardLeadPhase | null,
  call: Pick<StewardToolCall, 'tool' | 'command'>
): StewardLeadMoment | null {
  if (DECIDE_TOOLS.has(call.tool)) {
    return moved(current, 'deciding', 'lead-decide')
  }
  if (WATCH_TOOLS.has(call.tool)) {
    return moved(current, 'watching', 'lead-watch')
  }
  // Why Read: what the lead reads is a member's report or its diff, never its own edit.
  if (call.tool === 'Read') {
    return moved(current, 'reviewing', 'lead-review')
  }
  const command = call.tool === 'Bash' ? call.command?.trim().replace(/\s+/g, ' ') : undefined
  if (command === undefined) {
    return null
  }
  // Why decide first: `gh pr merge` after `gh pr view` in one command is the merge.
  if (DECIDE_COMMAND.test(command)) {
    return moved(current, 'deciding', 'lead-decide')
  }
  if (REVIEW_COMMAND.test(command)) {
    return moved(current, 'reviewing', 'lead-review')
  }
  return WATCH_COMMAND.test(command) ? moved(current, 'watching', 'lead-watch') : null
}

/** A prompt to the lead: the person's own asks for a decision, a watch line or a notice is watching. */
export function stewardLeadPromptMomentOf(
  current: StewardLeadPhase | null,
  originKind: string
): StewardLeadMoment | null {
  if (originKind === 'composer' || originKind === 'bridge') {
    return moved(current, 'deciding', 'person')
  }
  return originKind === 'plugin' || originKind === 'task-notification'
    ? moved(current, 'watching', 'lead-watch')
    : null
}

export const isLeadPhase = (phase: string | null): phase is StewardLeadPhase =>
  phase === 'watching' || phase === 'reviewing' || phase === 'deciding'

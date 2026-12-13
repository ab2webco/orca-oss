import type { ParsedAgentStatusPayload } from '../../shared/agent-status-types'

// Why both: Codex 0.177 foots the dialog `enter confirm · esc skip`; older builds said `press enter to confirm` (ORCA-1734).
const CODEX_HOOKS_REVIEW_FOOTERS = ['press enter to confirm', 'enter confirm · esc skip']

// Why loose: Codex redraws only the cells that changed, so the stream drops spaces and any letter the
// screen already held there (0.177.4 printed "hooks eed review"). Any three of these name the dialog.
const CODEX_HOOKS_REVIEW_PHRASES = [
  'hooks need review',
  'new or changed',
  'outside the sandbox after you trust them',
  'review hooks',
  'trust all and continue',
  'continue without trusting',
  'enter confirm',
  'esc skip'
].map(
  (phrase) =>
    new RegExp(
      phrase
        .replace(/\s+/g, '')
        .split('')
        .map((char) => char.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'))
        .join('\\s*'),
      'g'
    )
)
const CODEX_HOOKS_REVIEW_MIN_PHRASES = 3
// The dialog's rows sit within a few hundred characters; a wider spread is unrelated text.
const CODEX_HOOKS_REVIEW_SPAN = 1_000

// The runtime's pre-scans (TERMINAL_WAIT_BLOCKED_SENTINEL_RE) carry the same alternatives.
const CODEX_HOOKS_REVIEW_SENTINEL =
  /hooks need review|continue\s*without\s*trusting|trust\s*all\s*and\s*continue/i

// The composer Codex draws back once the dialog is answered, read as loosely as the dialog.
const CODEX_COMPOSER = /›\s*ask\s*codex|\?\s*for\s*shortcuts/g

/** Where Codex's "Hooks need review" startup dialog shows in a lowercased wait text, or -1 once answered. */
export function findCodexHooksReviewIndex(normalized: string): number {
  const index = findHooksReviewDialogIndex(normalized)
  return index !== -1 && lastMatchEnd(CODEX_COMPOSER, normalized) > index ? -1 : index
}

function findHooksReviewDialogIndex(normalized: string): number {
  const index = normalized.lastIndexOf('hooks need review')
  if (
    index !== -1 &&
    CODEX_HOOKS_REVIEW_FOOTERS.some((footer) => normalized.includes(footer, index))
  ) {
    return index
  }
  return findRedrawnHooksReviewIndex(normalized)
}

function findRedrawnHooksReviewIndex(normalized: string): number {
  if (!CODEX_HOOKS_REVIEW_SENTINEL.test(normalized)) {
    return -1
  }
  const ends = CODEX_HOOKS_REVIEW_PHRASES.map((pattern) =>
    lastMatchEnd(pattern, normalized)
  ).filter((end) => end !== -1)
  if (ends.length < CODEX_HOOKS_REVIEW_MIN_PHRASES) {
    return -1
  }
  const last = Math.max(...ends)
  const near = ends.filter((end) => last - end <= CODEX_HOOKS_REVIEW_SPAN)
  return near.length >= CODEX_HOOKS_REVIEW_MIN_PHRASES ? last : -1
}

function lastMatchEnd(pattern: RegExp, text: string): number {
  let end = -1
  pattern.lastIndex = 0
  for (let match = pattern.exec(text); match; match = pattern.exec(text)) {
    end = match.index + match[0].length
  }
  return end
}

const HOOKS_REVIEW_REASON = 'codex-hooks-review-prompt'

/**
 * The status a pane reports when the dialog comes or goes. Why: Codex runs no hook until its first
 * prompt, so without this a member on the dialog reports nothing and no one sees it (ORCA-1734).
 */
export function codexHooksReviewStatusChange(
  previous: { reason: string } | null,
  next: { reason: string } | null
): ParsedAgentStatusPayload | null {
  const was = previous?.reason === HOOKS_REVIEW_REASON
  if (next?.reason === HOOKS_REVIEW_REASON) {
    return was
      ? null
      : screenRead({
          state: 'blocked',
          prompt: '',
          agentType: 'codex',
          toolName: 'Hooks need review'
        })
  }
  // Why a boundary: answering the dialog finishes no turn, so nothing may read it as one.
  return was && next === null
    ? screenRead({ state: 'done', prompt: '', agentType: 'codex', sessionBoundary: true })
    : null
}

const screenReadStatuses = new WeakSet<ParsedAgentStatusPayload>()

function screenRead(payload: ParsedAgentStatusPayload): ParsedAgentStatusPayload {
  screenReadStatuses.add(payload)
  return payload
}

/** True for a status this module read off the screen rather than one the agent reported. */
export function isScreenReadAgentStatus(payload: ParsedAgentStatusPayload): boolean {
  return screenReadStatuses.has(payload)
}

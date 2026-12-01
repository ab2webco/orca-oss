import type { HostedReviewState } from './hosted-review'
import type { GameReviewGate } from './orchestrator-game-review-gate'
import type { StatusColorTone } from './status-colors'

/** Each gate's status tone, the same on the desktop card and the phone row (ORCA-1519). */
export const GAME_REVIEW_GATE_TONE: Record<GameReviewGate, StatusColorTone> = {
  none: 'idle',
  running: 'info',
  findings: 'warning',
  clean: 'success'
}

const GATES: readonly GameReviewGate[] = ['none', 'running', 'findings', 'clean']

/**
 * The review state a PR row shows: none without a lead's gate (a member's state, an older host)
 * or once the PR is merged or closed, when no review can hold it any more.
 */
export function gameReviewGateShownOf(pr: {
  state: HostedReviewState
  gate?: unknown
}): GameReviewGate | null {
  if (pr.state !== 'open' && pr.state !== 'draft') {
    return null
  }
  return GATES.find((one) => one === pr.gate) ?? null
}

import type { GameMergePolicy } from './orchestrator-game-merge-policy'
import type { GameMergeBlock, GameMergeReady } from './orchestrator-game-review-gate'
import type { GameReview } from './orchestrator-game-state'

const blocked = (blockedBy: GameMergeBlock, why: string): GameMergeReady => ({
  verdict: 'blocked',
  blockedBy,
  why
})

// Why reviewer blocks first: findings stay open after a push, and a lead must not read them as a CI wait.
function reviewBlockOf(review: GameReview, policy: GameMergePolicy | undefined) {
  const pr = `PR #${review.number}`
  if (review.gate === 'findings') {
    return blocked(
      'findings',
      `findings open on ${pr}: its author fixes them, then game review again`
    )
  }
  if (review.gate === 'running') {
    return blocked('running', `its reviewer is still reading ${pr}`)
  }
  // Why only with a policy: a project that never set one has no review to wait for.
  if (policy && review.gate !== 'clean') {
    return blocked('unreviewed', `no clean review at its head: game review ${review.number}`)
  }
  return null
}

function ownerWaitOf(policy: GameMergePolicy | undefined, pr: string): string | null {
  if (policy?.approver === 'owner') {
    return `${pr} waits for the person's yes (approver: owner): game ask-owner`
  }
  // Why: Orca reads no size outside tests yet, so over-lines cannot be ruled out (ORCA-1517).
  if (policy?.ownerWaits === 'over-lines') {
    return `${pr} waits for the person (size unread; over ${policy.overLines} lines waits): game ask-owner`
  }
  return null
}

/** Null for a PR that is not open: nothing to merge. */
export function gameMergeReadyOf(
  review: GameReview,
  policy: GameMergePolicy | undefined
): GameMergeReady | null {
  if (review.state !== 'open') {
    return null
  }
  const pr = `PR #${review.number}`
  const reviewBlock = reviewBlockOf(review, policy)
  if (reviewBlock?.blockedBy === 'findings') {
    return reviewBlock
  }
  if (review.ci !== 'success') {
    const waiting = review.ciWaiting?.length ? `, waiting on ${review.ciWaiting.join(', ')}` : ''
    return blocked('ci', `CI ${review.ci} on ${pr}${waiting}`)
  }
  // Why absent passes: GitLab and older hosts send no merge state, and CI already read green.
  if (review.mergeState && review.mergeState !== 'clean') {
    return blocked('merge-state', `merge state ${review.mergeState} on ${pr}`)
  }
  if (reviewBlock) {
    return reviewBlock
  }
  const owner = ownerWaitOf(policy, pr)
  if (owner) {
    return { verdict: 'owner', why: owner }
  }
  const judge =
    policy?.ownerWaits === 'user-visible' ? '; if users see the change, game ask-owner first' : ''
  const reviewed = review.gate === 'clean' ? 'review clean' : 'no review required'
  return { verdict: 'ready', why: `${pr} ready to merge: CI green, ${reviewed}${judge}` }
}

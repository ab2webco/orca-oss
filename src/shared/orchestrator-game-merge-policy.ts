/** Who approves a member's PR once an independent review found nothing open: the lead, or the person. */
export const GAME_MERGE_APPROVERS = ['lead', 'owner'] as const
export type GameMergeApprover = (typeof GAME_MERGE_APPROVERS)[number]

/** Which PRs still wait for the person when the lead approves; the lead judges `user-visible`. */
export const GAME_OWNER_WAITS = ['none', 'user-visible', 'over-lines'] as const
export type GameOwnerWaits = (typeof GAME_OWNER_WAITS)[number]

/** The project's merge policy, `orchestratorGame.orchestrator.mergePolicy` (ORCA-1337). */
export type GameMergePolicy = {
  approver: GameMergeApprover
  ownerWaits: GameOwnerWaits
  /** Changed lines outside tests past which a PR waits for the person; set only with `over-lines`. */
  overLines?: number
  /** Orca starts the reviewer itself once a member's PR is green with no review (ORCA-1520); absent is off. */
  autoReview?: true
  /** A risky PR also gets a second-provider reviewer, or a blind same-provider one (ORCA-1615); absent is off. */
  secondReview?: true
}

export const GAME_MERGE_POLICY_OVER_LINES_MAX = 100_000
const KEY = 'orchestratorGame.orchestrator.mergePolicy'
const KNOWN_KEYS = new Set(['approver', 'ownerWaits', 'overLines', 'autoReview', 'secondReview'])

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

const oneOf = <T extends string>(values: readonly T[], value: unknown): T | null =>
  values.find((one) => one === value) ?? null

/** The policy, or the warning that drops the whole key: a half-read policy could merge what should wait. */
export function parseGameMergePolicy(value: unknown): GameMergePolicy | string {
  if (!isRecord(value)) {
    return `${KEY} must be a mapping with approver and ownerWaits`
  }
  const unknown = Object.keys(value).find((key) => !KNOWN_KEYS.has(key))
  if (unknown !== undefined) {
    return `${KEY}.${unknown} is not a known setting`
  }
  const approver = oneOf(GAME_MERGE_APPROVERS, value.approver ?? 'lead')
  if (approver === null) {
    return `${KEY}.approver must be lead or owner`
  }
  const ownerWaits = oneOf(GAME_OWNER_WAITS, value.ownerWaits ?? 'none')
  if (ownerWaits === null) {
    return `${KEY}.ownerWaits must be none, user-visible or over-lines`
  }
  for (const flag of ['autoReview', 'secondReview'] as const) {
    if (value[flag] !== undefined && typeof value[flag] !== 'boolean') {
      return `${KEY}.${flag} must be true or false`
    }
  }
  const auto = {
    ...(value.autoReview === true && { autoReview: true as const }),
    ...(value.secondReview === true && { secondReview: true as const })
  }
  if (ownerWaits !== 'over-lines') {
    return value.overLines === undefined
      ? { approver, ownerWaits, ...auto }
      : `${KEY}.overLines is read only with ownerWaits: over-lines`
  }
  const lines = value.overLines
  return typeof lines === 'number' &&
    Number.isInteger(lines) &&
    lines >= 1 &&
    lines <= GAME_MERGE_POLICY_OVER_LINES_MAX
    ? { approver, ownerWaits, overLines: lines, ...auto }
    : `${KEY}.overLines must be a whole number of lines from 1 to ${GAME_MERGE_POLICY_OVER_LINES_MAX}`
}

function secondReviewLines(policy: GameMergePolicy, run: (command: string) => string): string[] {
  if (!policy.secondReview) {
    return []
  }
  const fallback =
    'Codex on a paired host, or a blind same-provider reviewer when none has a Codex account'
  return policy.autoReview
    ? [
        `  secondReview is on: on a PR touching a risky area, autoReview first starts ${run('game review <ticket> --codex')}`,
        `  (${fallback}); triage its F-numbered findings with ${run('game triage')}.`
      ]
    : [
        `  secondReview is on: on a PR touching a risky area, run ${run('game review <ticket> --codex')} first`,
        `  (${fallback}; that blind one is then the review) and triage its findings with ${run('game triage')}.`
      ]
}

/** The lead brief's merge rules; `run` spells an Orca command the way the brief does. */
export function gameMergePolicyBriefLines(
  policy: GameMergePolicy,
  run: (command: string) => string
): string[] {
  const review = [
    `  Before a member's PR can merge, launch a reviewer that is not its author: ${run('game review <ticket>')}`,
    "  with the PR, the ticket's acceptance and none of your conclusions. A finding it leaves open blocks the merge.",
    ...(policy.autoReview
      ? [
          '  autoReview is on: Orca starts that reviewer itself once the PR is green with no review, and',
          `  ${run('game watch --lead')} alerts when it did or could not; run it yourself only after a could-not alert.`
        ]
      : []),
    ...secondReviewLines(policy, run)
  ]
  if (policy.approver === 'owner') {
    return [
      '- Merge policy (orchestrator.mergePolicy): the person approves every PR.',
      ...review,
      `  Once CI is green and the review is clean, ask them with ${run('game ask-owner')} before you queue it.`
    ]
  }
  const waits =
    policy.ownerWaits === 'user-visible'
      ? [
          '  A PR that changes what a user sees or does (UI, copy, CLI output, behavior) also waits for',
          `  the person's yes through ${run('game ask-owner')}; you judge which PRs those are.`
        ]
      : policy.ownerWaits === 'over-lines'
        ? [
            `  A PR over ${policy.overLines} changed lines outside tests also waits for the person's yes through ${run('game ask-owner')}.`
          ]
        : []
  return [
    '- Merge policy (orchestrator.mergePolicy): you approve each PR after an independent review.',
    ...review,
    "  Queue it only when CI is green and the review is clean, never on its author's word alone.",
    ...waits
  ]
}

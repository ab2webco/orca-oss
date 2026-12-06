// Why its own shape: the gate imports this file, so importing the gate's type back would loop.
type GameReviewCounts = { actOn: number; consider: number; noted: number; dismissed: number }

/** What the lead does with one finding of a second-provider review (ORCA-1600). */
export const GAME_TRIAGE_DECISIONS = ['accept', 'reject', 'defer'] as const

export type GameTriageDecision = (typeof GAME_TRIAGE_DECISIONS)[number]

/** One finding by the number its reviewer gave it (`F1`), the decision and why. */
export type GameTriageFinding = { id: string; decision: GameTriageDecision; reason: string }

/** The lead's triage of one reviewer's findings at one PR head. */
export type GameReviewTriage = { at: string; findings: GameTriageFinding[] }

const FINDING_ID = /^F([1-9]\d{0,2})$/
const REASON_MAX = 500

const isObject = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

function findingOf(raw: unknown, index: number): GameTriageFinding {
  const where = `findings[${index}]`
  if (!isObject(raw)) {
    throw new Error(`${where} must be { "id": "F1", "decision": "accept", "reason": "…" }`)
  }
  const id = typeof raw.id === 'string' ? raw.id.trim().toUpperCase() : ''
  if (!FINDING_ID.test(id)) {
    throw new Error(`${where}.id must be the reviewer's number, like F1`)
  }
  const decision = raw.decision
  if (!GAME_TRIAGE_DECISIONS.includes(decision as GameTriageDecision)) {
    throw new Error(`${where}.decision must be ${GAME_TRIAGE_DECISIONS.join(', ')}`)
  }
  const reason = typeof raw.reason === 'string' ? raw.reason.replace(/\s+/g, ' ').trim() : ''
  if (reason === '' || reason.length > REASON_MAX) {
    throw new Error(`${where}.reason must say why in 1 to ${REASON_MAX} characters`)
  }
  return { id, decision: decision as GameTriageDecision, reason }
}

/** A triage file: `{ "headSha"?: "<sha>", "findings": [{ "id": "F1", "decision": "reject", "reason": "…" }] }`. */
export function parseGameReviewTriage(raw: unknown): {
  headSha?: string
  findings: GameTriageFinding[]
} {
  if (!isObject(raw) || !Array.isArray(raw.findings) || raw.findings.length === 0) {
    throw new Error('A triage needs a findings list with one entry per finding')
  }
  const findings = raw.findings.map(findingOf)
  const ids = findings.map((one) => one.id)
  const twice = ids.find((id, index) => ids.indexOf(id) !== index)
  if (twice) {
    throw new Error(`${twice} is triaged twice`)
  }
  const headSha = typeof raw.headSha === 'string' ? raw.headSha.trim() : undefined
  if (headSha !== undefined && !/^[0-9a-f]{7,64}$/i.test(headSha)) {
    throw new Error('headSha must be the reviewed commit sha')
  }
  return { ...(headSha ? { headSha } : {}), findings }
}

const totalOf = (counts: GameReviewCounts): number =>
  counts.actOn + counts.consider + counts.noted + counts.dismissed

/** The numbered findings a triage leaves out, F1 up to the count the reviewer reported. */
export function gameTriageMissingOf(
  findings: readonly GameTriageFinding[],
  counts: GameReviewCounts | undefined
): string[] {
  const ids = new Set(findings.map((one) => one.id))
  const total = counts ? totalOf(counts) : 0
  return Array.from({ length: total }, (_, index) => `F${index + 1}`).filter((id) => !ids.has(id))
}

/** Whether a triage settles a findings verdict: every finding decided, and none accepted to fix first. */
export function gameTriageSettles(
  triage: GameReviewTriage | undefined,
  counts: GameReviewCounts | undefined
): boolean {
  return (
    triage !== undefined &&
    gameTriageMissingOf(triage.findings, counts).length === 0 &&
    triage.findings.every((one) => one.decision !== 'accept')
  )
}

/** The comment a triage leaves on the ticket: the PR head it binds to and one line per finding. */
export function renderGameReviewTriageNote(input: {
  number: number
  headSha: string
  findings: readonly GameTriageFinding[]
}): string {
  const tally = GAME_TRIAGE_DECISIONS.map(
    (decision) => `${input.findings.filter((one) => one.decision === decision).length} ${decision}`
  ).join(', ')
  const head = input.headSha.slice(0, 10)
  return [
    `Codex review triage of PR #${input.number} at ${head}: ${tally}. It holds for ${head} only; a later push needs a new review.`,
    '',
    // Why one finding per line: Plane's writer pairs underscores across a line into italics.
    ...input.findings.map((one) => `- ${one.id} ${one.decision}: ${one.reason}`)
  ].join('\n')
}

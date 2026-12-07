/** Whether each artifact a worker_done names exists where its member works, checked by Orca (ORCA-1601). */

export type WorkerArtifactCheck = {
  kind: 'pr' | 'commit' | 'file' | 'report'
  ref: string
  verified: boolean
  /** What Orca found, or why the artifact is unverified; `unknown: …` when Orca could not read it. */
  detail: string
}

/** Stored next to the report it checked; `messageId` is that worker_done. */
export type WorkerReportEvidence = {
  messageId: string
  checkedAt: string
  verified: number
  artifacts: WorkerArtifactCheck[]
}

const ARTIFACTS_MAX = 20
const cut = (text: string): string => (text.length > 160 ? `${text.slice(0, 159)}…` : text)

export function workerReportEvidenceFrom(
  messageId: string,
  checks: readonly WorkerArtifactCheck[],
  checkedAt: string
): WorkerReportEvidence {
  const artifacts = checks
    .slice(0, ARTIFACTS_MAX)
    .map((one) => ({ ...one, ref: cut(one.ref), detail: cut(one.detail) }))
  const verified = artifacts.filter((one) => one.verified === true).length
  return { messageId, checkedAt, verified, artifacts }
}

/** The evidence a stored task result carries; null before Orca checked it. */
export function workerReportEvidenceOf(value: unknown): WorkerReportEvidence | null {
  const evidence = value as Partial<WorkerReportEvidence> | null | undefined
  return typeof evidence?.messageId === 'string' && Array.isArray(evidence.artifacts)
    ? workerReportEvidenceFrom(evidence.messageId, evidence.artifacts, String(evidence.checkedAt))
    : null
}

/** One line a lead reads: how many artifacts Orca verified, then each one it could not, with why. */
export function formatWorkerReportEvidence(evidence: WorkerReportEvidence): string {
  const unverified = evidence.artifacts
    .filter((one) => !one.verified)
    .map((one) => `${one.kind} ${one.ref} (${one.detail})`)
    .join('; ')
  const count = `${evidence.verified}/${evidence.artifacts.length} verified`
  return unverified ? `${count} · unverified: ${unverified}` : count
}

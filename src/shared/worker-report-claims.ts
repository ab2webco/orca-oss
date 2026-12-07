/** Each worker_done claim's evidence class, so a reader tells what was measured from what was not (ORCA-1597). */

import { workerReportEvidenceOf, type WorkerReportEvidence } from './worker-report-evidence'

export const WORKER_CLAIM_BASES = ['measured', 'inferred', 'guess'] as const
export type WorkerClaimBasis = (typeof WORKER_CLAIM_BASES)[number]

export type WorkerReportClaim = { claim: string; basis: Exclude<WorkerClaimBasis, 'measured'> }

/** A settled report's claims: how many were measured, and every other one with its label. */
export type WorkerReportClaims = {
  outcome: 'succeeded' | 'failed'
  measured: number
  unverified: WorkerReportClaim[]
  /** Orca's own check of the report's artifacts (ORCA-1601); absent until it ran or when none were named. */
  evidence?: WorkerReportEvidence
}

const UNVERIFIED_MAX = 5
const CLAIM_MAX = 160

/** live and unit are measured; a none claim is what the member labeled it, a guess when unlabeled. */
export function claimBasisOf(entry: { level?: unknown; basis?: unknown }): WorkerClaimBasis {
  if (entry.level === 'live' || entry.level === 'unit') {
    return 'measured'
  }
  return entry.basis === 'inferred' ? 'inferred' : 'guess'
}

const NUMBER = /\d/
const PATH =
  /[\w.~-]+[/\\][\w.-]+|\b[\w-]+\.(?:[cm]?[jt]sx?|json|md|png|jpe?g|log|txt|ya?ml|sh|py)\b/
const COMMAND =
  /`[^`]+`|\b(?:npm|pnpm|npx|yarn|node|git|gh|glab|orca|vitest|playwright|tsc|oxlint|cargo|python3?|bash|curl)\b/

/** Whether measured evidence names a command, a path or a number, which a reader can rerun or open. */
export function hasConcreteEvidence(evidence: string): boolean {
  return NUMBER.test(evidence) || PATH.test(evidence) || COMMAND.test(evidence)
}

const cut = (text: string): string =>
  text.length > CLAIM_MAX ? `${text.slice(0, CLAIM_MAX - 1)}…` : text

/** The claims a stored worker_done result carries; null when it has no envelope to read. */
export function workerReportClaimsOf(result: string | null): WorkerReportClaims | null {
  try {
    const parsed = JSON.parse(result ?? 'null') as {
      outcome?: unknown
      envelope?: { verification?: unknown } | null
      evidence?: unknown
    } | null
    const verification = parsed?.envelope?.verification
    if (!Array.isArray(verification) || parsed?.outcome === undefined) {
      return null
    }
    const entries = verification.filter(
      (one): one is { claim: string; level?: unknown; basis?: unknown } =>
        typeof one?.claim === 'string'
    )
    const unverified = entries.flatMap((one) => {
      const basis = claimBasisOf(one)
      return basis === 'measured' ? [] : [{ claim: cut(one.claim), basis }]
    })
    const evidence = workerReportEvidenceOf(parsed.evidence)
    return {
      outcome: parsed.outcome === 'succeeded' ? 'succeeded' : 'failed',
      measured: entries.length - unverified.length,
      unverified: unverified.slice(0, UNVERIFIED_MAX),
      ...(evidence ? { evidence } : {})
    }
  } catch {
    return null
  }
}

/** One line a lead reads: the measured count, then each claim that is not proven, labeled. */
export function formatWorkerReportClaims(claims: Omit<WorkerReportClaims, 'outcome'>): string {
  const measured = claims.measured === 0 ? 'no measured claim' : `${claims.measured} measured`
  const rest = claims.unverified.map((one) => `${one.claim} (${one.basis})`).join('; ')
  return rest ? `${measured} · unverified: ${rest}` : measured
}

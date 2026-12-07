import { z } from 'zod'
import type { WorkerReportOutcome } from './types'
import {
  claimBasisOf,
  hasConcreteEvidence,
  WORKER_CLAIM_BASES
} from '../../../shared/worker-report-claims'

export const WORKER_ENVELOPE_STATUSES = ['success', 'blocked', 'failed'] as const
export const WORKER_ENVELOPE_ARTIFACT_KINDS = ['pr', 'commit', 'file', 'report'] as const
export const WORKER_ENVELOPE_VERIFICATION_LEVELS = ['live', 'unit', 'none'] as const
export const WORKER_ENVELOPE_REVIEW_VERDICTS = ['findings', 'clean'] as const

// Why: measured on ORCA-178 — re-briefing a derailed worker in its own session
// did not recover it, so the in-session loop is capped and the coordinator
// starts a fresh session instead of re-prompting a session with bad context.
export const MAX_ENVELOPE_CORRECTION_ATTEMPTS = 2

function nonEmptyText(field: string): z.ZodString {
  return z.string().trim().min(1, `${field} must not be empty`)
}

// Why: the correction loop is only useful if the message names the allowed
// values; Zod's default "Invalid input" costs the worker a whole round.
function expected(field: string, values: readonly string[]): string {
  return `${field} must be one of ${values.join('|')}`
}

const ArtifactSchema = z.strictObject({
  kind: z.enum(WORKER_ENVELOPE_ARTIFACT_KINDS, {
    error: expected('kind', WORKER_ENVELOPE_ARTIFACT_KINDS)
  }),
  ref: nonEmptyText('ref')
})

const VerificationSchema = z
  .strictObject({
    claim: nonEmptyText('claim'),
    evidence: z.string({ error: 'evidence must be a string' }).trim(),
    level: z.enum(WORKER_ENVELOPE_VERIFICATION_LEVELS, {
      error: expected('level', WORKER_ENVELOPE_VERIFICATION_LEVELS)
    }),
    // Why optional: level already says live or unit is measured; basis labels a none claim (ORCA-1597).
    basis: z.enum(WORKER_CLAIM_BASES, { error: expected('basis', WORKER_CLAIM_BASES) }).optional()
  })
  .superRefine((entry, ctx) => {
    if (entry.level !== 'none' && entry.evidence.length === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['evidence'],
        message: `level "${entry.level}" requires evidence; use level "none" when the claim was not verified`
      })
    }
    if (entry.basis !== undefined && (entry.basis === 'measured') !== (entry.level !== 'none')) {
      ctx.addIssue({
        code: 'custom',
        path: ['basis'],
        message:
          entry.level === 'none'
            ? 'basis "measured" needs level live or unit; a claim you did not verify is inferred or guess'
            : `level "${entry.level}" is measured; drop basis or set it to "measured"`
      })
    }
  })

function findingCount(field: string): z.ZodNumber {
  return z
    .number({ error: `${field} must be a number` })
    .int(`${field} must be a whole number`)
    .min(0, `${field} must not be negative`)
}

// Why optional: only a reviewer sends it, and every other worker's envelope stays as it was (ORCA-1515).
export const WorkerReviewSchema = z
  .strictObject({
    url: z.url({ protocol: /^https?$/, error: 'url must be the PR or MR http(s) URL' }),
    headSha: z
      .string({ error: 'headSha must be a string' })
      .trim()
      .regex(/^[0-9a-f]{7,64}$/i, 'headSha must be the reviewed commit sha'),
    verdict: z.enum(WORKER_ENVELOPE_REVIEW_VERDICTS, {
      error: expected('verdict', WORKER_ENVELOPE_REVIEW_VERDICTS)
    }),
    counts: z.strictObject(
      {
        actOn: findingCount('actOn'),
        consider: findingCount('consider'),
        noted: findingCount('noted'),
        dismissed: findingCount('dismissed')
      },
      { error: 'counts must be { actOn, consider, noted, dismissed }' }
    )
  })
  .superRefine((review, ctx) => {
    if (review.verdict === 'clean' && review.counts.actOn > 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['verdict'],
        message: `verdict "clean" contradicts ${review.counts.actOn} act-on finding(s); report "findings"`
      })
    }
  })

export const WorkerDoneEnvelopeSchema = z
  .strictObject({
    status: z.enum(WORKER_ENVELOPE_STATUSES, {
      error: expected('status', WORKER_ENVELOPE_STATUSES)
    }),
    summary: nonEmptyText('summary'),
    artifacts: z
      .array(ArtifactSchema, { error: 'artifacts must be an array of { kind, ref }' })
      .default([]),
    verification: z
      .array(VerificationSchema, {
        error: 'verification must be an array of { claim, evidence, level }'
      })
      .default([]),
    outOfScopeWrites: z
      .array(nonEmptyText('outOfScopeWrites entry'), {
        error: 'outOfScopeWrites must be an array of paths'
      })
      .default([]),
    notesForNextAgent: z.string({ error: 'notesForNextAgent must be a string' }).default(''),
    review: WorkerReviewSchema.optional()
  })
  .superRefine((envelope, ctx) => {
    if (envelope.status !== 'success') {
      // Why: a reviewer that did not finish has no verdict, and a partial one would read as clean.
      if (envelope.review) {
        ctx.addIssue({
          code: 'custom',
          path: ['review'],
          message: `status "${envelope.status}" cannot carry a review verdict; finish the review or drop the field`
        })
      }
      return
    }
    if (envelope.verification.length === 0) {
      ctx.addIssue({
        code: 'custom',
        path: ['verification'],
        message: 'status "success" requires at least one verification claim'
      })
      return
    }
    // Why: an unlabeled none claim in a success reads as proven; labeled inferred or guess, it does not (ORCA-1597).
    envelope.verification.forEach((entry, index) => {
      if (entry.level === 'none' && entry.basis === undefined) {
        ctx.addIssue({
          code: 'custom',
          path: ['verification', index, 'level'],
          message:
            'status "success" cannot carry an unlabeled claim with level "none"; give live or unit evidence, label it basis "inferred" or "guess", drop the claim, or report status "blocked"'
        })
      }
    })
    const measured = envelope.verification.filter((entry) => claimBasisOf(entry) === 'measured')
    if (!measured.some((entry) => hasConcreteEvidence(entry.evidence))) {
      ctx.addIssue({
        code: 'custom',
        path: ['verification'],
        message:
          'status "success" requires a measured claim (level live or unit) whose evidence names a command, a path or a number; an inferred or guess claim never counts'
      })
    }
  })

export type WorkerDoneEnvelope = z.infer<typeof WorkerDoneEnvelopeSchema>

export type WorkerDoneEnvelopeParseResult =
  | { ok: true; envelope: WorkerDoneEnvelope }
  | { ok: false; errors: string[] }

const ENVELOPE_KEYS = [
  'status',
  'summary',
  'artifacts',
  'verification',
  'outOfScopeWrites',
  'notesForNextAgent',
  'review'
]

function toCamelCase(key: string): string {
  return key.replace(/_([a-z])/g, (_match, letter: string) => letter.toUpperCase())
}

function formatIssuePath(path: readonly PropertyKey[]): string {
  if (path.length === 0) {
    return 'envelope'
  }
  return path.reduce<string>((acc, segment) => {
    if (typeof segment === 'number') {
      return `${acc}[${segment}]`
    }
    return acc.length === 0 ? String(segment) : `${acc}.${String(segment)}`
  }, '')
}

function describeUnrecognizedKeys(keys: readonly string[], path: readonly PropertyKey[]): string {
  const described = keys.map((key) => {
    const camel = toCamelCase(key)
    // Why: the ticket text spells these snake_case; name the camelCase field
    // so the correction round is one edit rather than a guess.
    return camel !== key && ENVELOPE_KEYS.includes(camel) ? `${key} (use ${camel})` : key
  })
  return `${formatIssuePath(path)}: unknown field(s) ${described.join(', ')}`
}

function formatIssues(issues: readonly z.core.$ZodIssue[]): string[] {
  return issues.map((issue) => {
    if (issue.code === 'unrecognized_keys') {
      return describeUnrecognizedKeys(issue.keys, issue.path)
    }
    return `${formatIssuePath(issue.path)}: ${issue.message}`
  })
}

export function parseWorkerDoneEnvelope(value: unknown): WorkerDoneEnvelopeParseResult {
  if (value === undefined || value === null) {
    return {
      ok: false,
      errors: [
        'envelope: missing. worker_done requires a typed envelope (status, summary, artifacts, verification, outOfScopeWrites, notesForNextAgent).'
      ]
    }
  }
  const result = WorkerDoneEnvelopeSchema.safeParse(value)
  if (result.success) {
    return { ok: true, envelope: result.data }
  }
  return { ok: false, errors: formatIssues(result.error.issues) }
}

export function envelopeStatusOutcome(status: WorkerDoneEnvelope['status']): WorkerReportOutcome {
  return status === 'success' ? 'succeeded' : 'failed'
}

export function buildEnvelopeCorrectionReason(errors: string[], attempt: number): string {
  const remaining = MAX_ENVELOPE_CORRECTION_ATTEMPTS - attempt
  return (
    `worker_done envelope rejected (correction ${attempt} of ${MAX_ENVELOPE_CORRECTION_ATTEMPTS}, ` +
    `${remaining} left): ${errors.join('; ')}. ` +
    'Resend the same worker_done with a corrected --envelope-file.'
  )
}

export function buildEnvelopeExhaustedReason(errors: string[]): string {
  return (
    `worker_done envelope still invalid after ${MAX_ENVELOPE_CORRECTION_ATTEMPTS} corrections; ` +
    'this session will not be asked again. The coordinator must start a fresh worker session with ' +
    `this failure appended to the brief. Last errors: ${errors.join('; ')}.`
  )
}

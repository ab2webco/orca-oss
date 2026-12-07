import { GIT_HISTORY_MAX_LIMIT, type GitHistoryResult } from '../../../shared/git-history-types'
import type { RuntimeFilePreviewResult } from '../../../shared/runtime-types'
import {
  workerReportEvidenceFrom,
  type WorkerArtifactCheck,
  type WorkerReportEvidence
} from '../../../shared/worker-report-evidence'
import type { OrchestrationDb } from './db'
import type { WorkerDoneEnvelope } from './worker-done-envelope'
import { PNG_TOO_LARGE, pngCaptureProblem } from './png-capture-check'

/** Checks a worker_done's artifacts where its member works, local or on a paired host (ORCA-1601). */

type Artifact = WorkerDoneEnvelope['artifacts'][number]

export type EvidenceReview = { number: number; headSha?: string | null }

/** The same three reads answer locally and on a paired host, so the member's worktree is read where it lives. */
export type EvidenceSource = {
  call: (
    method: 'worktree.show' | 'git.history' | 'files.readPreview',
    params: Record<string, unknown>
  ) => Promise<unknown>
  /** The member's worktree selector on the host that runs it. */
  worktree: string
  /** The branch's PR or MR, read from the home's review cache. */
  reviewOf: (branch: string, head: string | null) => Promise<EvidenceReview | null>
}

type Place = { branch: string | null; head: string | null; commits: string[] }
type Outcome = { ok: boolean; detail: string }
const bad = (detail: string): Outcome => ({ ok: false, detail })
// Why a prefix: a read that failed is not a check that failed, and neither reads as passed.
const unread = (why: string): string => `unknown: ${why}`

const short = (sha: string): string => sha.slice(0, 7)
const messageOf = (error: unknown): string =>
  error instanceof Error ? error.message : String(error)

async function placeOf(source: EvidenceSource): Promise<Place> {
  const history = (await source.call('git.history', {
    worktree: source.worktree,
    limit: GIT_HISTORY_MAX_LIMIT
  })) as GitHistoryResult
  const current = history.currentRef
  return {
    branch: current?.category === 'branches' ? current.name : null,
    head: current?.revision ?? null,
    commits: history.items.map((one) => one.id.toLowerCase())
  }
}

async function checkPr(ref: string, place: Place, source: EvidenceSource): Promise<Outcome> {
  if (!place.branch || !place.head) {
    return bad('the worktree has no branch head')
  }
  const named = /(?:^|[#/!])(\d+)\/?$/.exec(ref.trim())?.[1]
  const review = await source.reviewOf(place.branch, place.head)
  if (!review) {
    return bad(`no PR for branch ${place.branch}`)
  }
  if (named && Number(named) !== review.number) {
    return bad(`branch ${place.branch} has PR #${review.number}, not #${named}`)
  }
  if (!review.headSha) {
    return bad(unread(`PR #${review.number} reports no head`))
  }
  return review.headSha.toLowerCase() === place.head.toLowerCase()
    ? { ok: true, detail: `PR #${review.number} at branch head ${short(place.head)}` }
    : bad(
        `PR #${review.number} head ${short(review.headSha)} is not the branch head ${short(place.head)}`
      )
}

function checkCommit(ref: string, place: Place): Outcome {
  const sha = /\b[0-9a-f]{7,40}\b/i.exec(ref)?.[0]?.toLowerCase()
  if (!sha) {
    return bad('not a commit sha')
  }
  const branch = place.branch ?? 'HEAD'
  return place.commits.some((id) => id.startsWith(sha))
    ? { ok: true, detail: `on ${branch}` }
    : bad(`not in the last ${GIT_HISTORY_MAX_LIMIT} commits of ${branch}`)
}

const normalized = (path: string): string => path.replace(/\\/g, '/').replace(/\/+$/, '')
const isAbsolute = (path: string): boolean => /^(?:\/|~|[a-z]:\/)/i.test(path)

/** The ref as a path inside the worktree; null when it points outside it. */
export function worktreeRelativePath(ref: string, root: string): string | null {
  const path = normalized(
    ref
      .trim()
      .replace(/^file:\/\//, '')
      .replace(/:\d+(?::\d+)?$/, '')
  )
  let relative = path.replace(/^\.\//, '')
  if (isAbsolute(path)) {
    const base = normalized(root)
    // Why lower-case on a drive path: Windows compares paths without case.
    const fold = (text: string) => (/^[a-z]:\//i.test(base) ? text.toLowerCase() : text)
    if (!fold(path).startsWith(`${fold(base)}/`)) {
      return null
    }
    relative = path.slice(base.length + 1)
  }
  return relative === '' || relative.split('/').includes('..') ? null : relative
}

async function checkFile(ref: string, root: string, source: EvidenceSource): Promise<Outcome> {
  const relative = worktreeRelativePath(ref, root)
  if (!relative) {
    return bad('outside the member worktree')
  }
  const capture = /\.png$/i.test(relative)
  let preview: RuntimeFilePreviewResult
  try {
    preview = (await source.call('files.readPreview', {
      worktree: source.worktree,
      relativePath: relative
    })) as RuntimeFilePreviewResult
  } catch (error) {
    const message = messageOf(error)
    if (message.includes('file_too_large')) {
      // Why: only a file with content is too large, but a capture that big is not read pixel by pixel.
      return capture
        ? bad(unread('too large to check as a capture'))
        : { ok: true, detail: 'exists' }
    }
    return bad(/ENOENT|not.?found|no such file/i.test(message) ? 'missing' : unread(message))
  }
  if (capture) {
    const problem = preview.isImage
      ? pngCaptureProblem(Buffer.from(preview.content, 'base64'))
      : 'not a PNG'
    if (problem === PNG_TOO_LARGE) {
      return bad(unread(problem))
    }
    return problem ? bad(problem) : { ok: true, detail: 'a non-blank PNG' }
  }
  return preview.isBinary || preview.content.trim().length > 0
    ? { ok: true, detail: 'exists' }
    : bad('empty')
}

/** One check per artifact; a read that fails marks its artifacts unknown, never the whole report. */
export async function checkWorkerReportArtifacts(
  artifacts: readonly Artifact[],
  source: EvidenceSource
): Promise<WorkerArtifactCheck[]> {
  let place: Promise<Place> | undefined
  let root: Promise<string> | undefined
  const read = <T>(what: string, promise: Promise<T>): Promise<T> =>
    promise.catch((error: unknown) => {
      throw new Error(`member ${what} not read: ${messageOf(error)}`)
    })
  const placeRead = () => (place ??= read('git history', placeOf(source)))
  const rootRead = () =>
    (root ??= read(
      'worktree',
      source
        .call('worktree.show', { worktree: source.worktree })
        .then((shown) => (shown as { worktree: { path: string } }).worktree.path)
    ))
  return Promise.all(
    artifacts.map(async ({ kind, ref }): Promise<WorkerArtifactCheck> => {
      const outcome = await (
        kind === 'pr'
          ? placeRead().then((at) => checkPr(ref, at, source))
          : kind === 'commit'
            ? placeRead().then((at) => checkCommit(ref, at))
            : rootRead().then((at) => checkFile(ref, at, source))
      ).catch((error: unknown) => bad(unread(messageOf(error))))
      return { kind, ref, verified: outcome.ok, detail: outcome.detail }
    })
  )
}

export type EvidenceRecordDeps = {
  db: Pick<OrchestrationDb, 'getDispatchContextById' | 'getTask' | 'recordWorkerReportEvidence'>
  /** Where the dispatch's member works; null when Orca cannot tell. */
  sourceOf: (dispatchId: string) => Promise<EvidenceSource | null>
  now?: () => Date
}

function reportArtifactsOf(result: string | null | undefined, messageId: string): Artifact[] {
  try {
    // Why no shape check: the envelope in a result already passed WorkerDoneEnvelopeSchema.
    const parsed = JSON.parse(result ?? 'null') as {
      messageId?: string
      envelope?: { artifacts?: Artifact[] } | null
    } | null
    return parsed?.messageId === messageId ? (parsed.envelope?.artifacts ?? []) : []
  } catch {
    return []
  }
}

/** Checks a settled worker_done's artifacts and stores the result beside it; null when it named none. */
export async function recordWorkerReportEvidence(
  deps: EvidenceRecordDeps,
  dispatchId: string,
  messageId: string
): Promise<WorkerReportEvidence | null> {
  const taskId = deps.db.getDispatchContextById(dispatchId)?.task_id
  const artifacts = taskId ? reportArtifactsOf(deps.db.getTask(taskId)?.result, messageId) : []
  if (!taskId || artifacts.length === 0) {
    return null
  }
  const source = await deps.sourceOf(dispatchId).catch(() => null)
  const checks = source
    ? await checkWorkerReportArtifacts(artifacts, source)
    : artifacts.map(({ kind, ref }) => ({
        kind,
        ref,
        verified: false,
        detail: unread('Orca cannot tell where the member works')
      }))
  const evidence = workerReportEvidenceFrom(
    messageId,
    checks,
    (deps.now?.() ?? new Date()).toISOString()
  )
  return deps.db.recordWorkerReportEvidence(taskId, messageId, JSON.stringify(evidence))
    ? evidence
    : null
}

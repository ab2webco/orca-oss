import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import { gameReviewGateOf } from '../../shared/orchestrator-game-review-gate'
import {
  GameReviewRecords,
  gameReviewReportOfResult,
  withoutEndedReviewers
} from './orchestrator-game-review-records'
import { SUCCESS_ENVELOPE } from './orchestration/worker-done-envelope-fixture'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

const AT = '2026-12-01T10:00:00.000Z'
const URL = 'https://github.com/org/repo/pull/7'
const HEAD = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678'
const REVIEW = {
  url: URL,
  headSha: HEAD,
  verdict: 'findings' as const,
  counts: { actOn: 1, consider: 0, noted: 2, dismissed: 0 }
}
// Why this shape: both the local and the paired-host worker_done store the envelope in the task result.
const resultWith = (envelope: unknown) =>
  JSON.stringify({ provenance: 'worker_report', outcome: 'succeeded', envelope })

function recordsIn(dir = mkdtempSync(join(tmpdir(), 'orca-game-reviews-'))) {
  dirs.push(dir)
  return {
    dir,
    records: new GameReviewRecords(
      () => dir,
      () => AT
    )
  }
}

describe('GameReviewRecords', () => {
  it('reads a started reviewer as running, then its verdict, and keeps both across a restart', async () => {
    const { dir, records } = recordsIn()
    await records.start({ url: URL, headSha: HEAD, dispatchId: 'ctx_reviewer' })
    expect(gameReviewGateOf(await records.read(), { url: URL, headSha: HEAD })).toBe('running')

    const tasks = [
      { id: 'task_review', result: resultWith({ ...SUCCESS_ENVELOPE, review: REVIEW }) }
    ]
    await records.reportTasks(tasks, () => 'ctx_reviewer')

    const reopened = await new GameReviewRecords(() => dir).read()
    expect(reopened).toEqual([
      {
        url: URL,
        headSha: HEAD,
        dispatchId: 'ctx_reviewer',
        startedAt: AT,
        verdict: 'findings',
        counts: REVIEW.counts,
        reportedAt: AT
      }
    ])
    expect(gameReviewGateOf(reopened, { url: URL, headSha: HEAD })).toBe('findings')
  })

  it('records a verdict no start announced, and reads each task once', async () => {
    const { dir, records } = recordsIn()
    const clean = { ...REVIEW, verdict: 'clean', counts: { ...REVIEW.counts, actOn: 0 } }
    const tasks = [
      { id: 'task_plain', result: resultWith(SUCCESS_ENVELOPE) },
      { id: 'task_review', result: resultWith({ ...SUCCESS_ENVELOPE, review: clean }) }
    ]
    const dispatchOf = (taskId: string) => `ctx_${taskId}`
    await records.reportTasks(tasks, dispatchOf)
    const written = readFileSync(join(dir, 'records.json'), 'utf8')
    await records.reportTasks(tasks, () => {
      throw new Error('a task read twice')
    })
    expect(readFileSync(join(dir, 'records.json'), 'utf8')).toBe(written)
    expect(gameReviewGateOf(await records.read(), { url: URL, headSha: HEAD })).toBe('clean')
  })

  it('keeps the first verdict of a dispatch when the same report is read again', async () => {
    const { records } = recordsIn()
    await records.report([{ dispatchId: 'ctx_reviewer', review: REVIEW }])
    const again = await records.report([
      { dispatchId: 'ctx_reviewer', review: { ...REVIEW, verdict: 'clean' } }
    ])
    expect(again.map((one) => one.verdict)).toEqual(['findings'])
  })

  it('reads a task again when writing its verdict failed', async () => {
    const { dir } = recordsIn()
    const blocker = join(dir, 'not-a-dir')
    writeFileSync(blocker, '')
    let target = blocker
    const records = new GameReviewRecords(
      () => target,
      () => AT
    )
    const tasks = [
      { id: 'task_review', result: resultWith({ ...SUCCESS_ENVELOPE, review: REVIEW }) }
    ]
    await expect(records.reportTasks(tasks, () => 'ctx_reviewer')).rejects.toThrow()

    target = dir
    const kept = await records.reportTasks(tasks, () => 'ctx_reviewer')
    expect(kept.map((one) => one.verdict)).toEqual(['findings'])
  })

  it('triages the Codex verdict at its head, keeps the reviewer kind, and refuses a gap (ORCA-1600)', async () => {
    const { dir, records } = recordsIn()
    await records.start({ url: URL, headSha: HEAD, dispatchId: 'ctx_default' })
    await records.start({ url: URL, headSha: HEAD, dispatchId: 'ctx_codex', reviewer: 'codex' })
    await records.reportTasks(
      [
        {
          id: 'task_default',
          result: resultWith({
            ...SUCCESS_ENVELOPE,
            review: {
              ...REVIEW,
              verdict: 'clean',
              counts: { actOn: 0, consider: 0, noted: 0, dismissed: 0 }
            }
          })
        },
        { id: 'task_codex', result: resultWith({ ...SUCCESS_ENVELOPE, review: REVIEW }) }
      ],
      (task) => (task === 'task_codex' ? 'ctx_codex' : 'ctx_default')
    )
    expect(gameReviewGateOf(await records.read(), { url: URL, headSha: HEAD })).toBe('findings')

    const reject = (id: string) => ({ id, decision: 'reject' as const, reason: 'not reachable' })
    await expect(
      records.triage({ url: URL, headSha: HEAD, findings: [reject('F1')] })
    ).rejects.toThrow('Triage every finding: F2, F3 has no decision')
    await expect(
      records.triage({ url: URL, headSha: 'ffff0000', findings: [reject('F1')] })
    ).rejects.toThrow(`No Codex or single-provider verdict on ${URL} at ffff0000 to triage yet`)

    const triaged = await records.triage({
      url: `${URL}/`,
      headSha: HEAD.slice(0, 10),
      findings: [reject('F1'), reject('F2'), { id: 'F3', decision: 'defer', reason: 'ORCA-1701' }]
    })

    expect(triaged).toMatchObject({
      dispatchId: 'ctx_codex',
      reviewer: 'codex',
      triage: { at: AT }
    })
    const reopened = await new GameReviewRecords(() => dir).read()
    expect(gameReviewGateOf(reopened, { url: URL, headSha: HEAD })).toBe('clean')
  })

  it('triages the single-provider fallback verdict like a Codex one (ORCA-1600)', async () => {
    const { records } = recordsIn()
    await records.start({ url: URL, headSha: HEAD, dispatchId: 'ctx_one', reviewer: 'single' })
    await records.reportTasks(
      [{ id: 'task_one', result: resultWith({ ...SUCCESS_ENVELOPE, review: REVIEW }) }],
      () => 'ctx_one'
    )
    const defer = (id: string) => ({ id, decision: 'defer' as const, reason: 'ORCA-1701' })

    const triaged = await records.triage({
      url: URL,
      headSha: HEAD,
      findings: [defer('F1'), defer('F2'), defer('F3')]
    })

    expect(triaged).toMatchObject({ dispatchId: 'ctx_one', reviewer: 'single' })
    expect(gameReviewGateOf(await records.read(), { url: URL, headSha: HEAD })).toBe('clean')
  })

  it('reads an empty list when the file is missing or not a list', async () => {
    expect(await recordsIn().records.read()).toEqual([])
    const { dir } = recordsIn()
    writeFileSync(join(dir, 'records.json'), '{"url":"x"}')
    expect(await new GameReviewRecords(() => dir).read()).toEqual([])
  })
})

describe('gameReviewReportOfResult', () => {
  it('reads the review a settled task carried, and nothing from any other result', () => {
    expect(gameReviewReportOfResult(resultWith({ ...SUCCESS_ENVELOPE, review: REVIEW }))).toEqual(
      REVIEW
    )
    expect(gameReviewReportOfResult(resultWith(SUCCESS_ENVELOPE))).toBeNull()
    expect(gameReviewReportOfResult(resultWith(null))).toBeNull()
    expect(gameReviewReportOfResult('not json')).toBeNull()
    expect(gameReviewReportOfResult(null)).toBeNull()
  })
})

describe('withoutEndedReviewers', () => {
  it('drops a reviewer that ended with no verdict and keeps every verdict and live reviewer', () => {
    const base = { url: URL, headSha: HEAD, startedAt: AT }
    const records = [
      { ...base, dispatchId: 'ctx_live' },
      { ...base, dispatchId: 'ctx_failed' },
      { ...base, dispatchId: 'ctx_done', verdict: 'clean' as const }
    ]
    expect(
      withoutEndedReviewers(records, (id) => id === 'ctx_live').map((one) => one.dispatchId)
    ).toEqual(['ctx_live', 'ctx_done'])
  })
})

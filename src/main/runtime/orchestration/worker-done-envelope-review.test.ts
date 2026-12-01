import { describe, expect, it } from 'vitest'
import { parseWorkerDoneEnvelope } from './worker-done-envelope'
import { SUCCESS_ENVELOPE } from './worker-done-envelope-fixture'
import { renderGameReviewBrief } from '../../../shared/orchestrator-game-review-brief'

const REVIEW = {
  url: 'https://github.com/org/repo/pull/7',
  headSha: 'a1b2c3d4e5',
  verdict: 'findings',
  counts: { actOn: 2, consider: 1, noted: 0, dismissed: 3 }
}

const errorsOf = (envelope: unknown): string => {
  const parsed = parseWorkerDoneEnvelope(envelope)
  return parsed.ok ? '' : parsed.errors.join(' ')
}

describe('worker_done envelope review field (ORCA-1515)', () => {
  it("carries a reviewer's verdict and counts", () => {
    expect(parseWorkerDoneEnvelope({ ...SUCCESS_ENVELOPE, review: REVIEW })).toMatchObject({
      ok: true,
      envelope: { review: REVIEW }
    })
  })

  it('accepts a GitLab merge request', () => {
    const mr = { ...REVIEW, url: 'https://gitlab.com/group/project/-/merge_requests/12' }
    expect(parseWorkerDoneEnvelope({ ...SUCCESS_ENVELOPE, review: mr }).ok).toBe(true)
  })

  it("leaves an envelope without one as it was, so other workers' reports do not change", () => {
    const parsed = parseWorkerDoneEnvelope(SUCCESS_ENVELOPE)
    expect(parsed.ok && 'review' in parsed.envelope).toBe(false)
  })

  it('refuses clean while an act-on finding is counted', () => {
    expect(errorsOf({ ...SUCCESS_ENVELOPE, review: { ...REVIEW, verdict: 'clean' } })).toContain(
      'review.verdict: verdict "clean" contradicts 2 act-on finding(s)'
    )
  })

  it('refuses a verdict on a report that did not succeed', () => {
    expect(
      errorsOf({ status: 'blocked', summary: 'Could not check out the PR.', review: REVIEW })
    ).toContain('status "blocked" cannot carry a review verdict')
  })

  it.each([
    ['url', { url: 'file:///tmp/pr' }, 'review.url: url must be the PR or MR http(s) URL'],
    ['headSha', { headSha: 'main' }, 'review.headSha: headSha must be the reviewed commit sha'],
    ['verdict', { verdict: 'approved' }, 'review.verdict: verdict must be one of findings|clean'],
    [
      'counts',
      { counts: { ...REVIEW.counts, actOn: -1 } },
      'review.counts.actOn: actOn must not be negative'
    ],
    ['unknown key', { reviewer: 'me' }, 'review: unknown field(s) reviewer']
  ])('names the field when the %s is wrong', (_name, patch, message) => {
    expect(errorsOf({ ...SUCCESS_ENVELOPE, review: { ...REVIEW, ...patch } })).toContain(message)
  })

  // Why: the built-in brief shows a reviewer this field, and the strict envelope must take it (ORCA-1516).
  it('accepts the review field the built-in brief shows, once the verdict is picked', () => {
    const brief = renderGameReviewBrief({
      ticket: 'CIN-12',
      review: { provider: 'github', number: 7, url: REVIEW.url, headSha: REVIEW.headSha }
    })
    const shown = JSON.parse(brief.split('\n').at(-1) ?? '') as Record<string, unknown>
    expect(errorsOf({ ...SUCCESS_ENVELOPE, review: { ...shown, verdict: 'clean' } })).toBe('')
  })
})

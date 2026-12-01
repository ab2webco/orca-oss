import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, describe, expect, it } from 'vitest'
import {
  GAME_AUTO_REVIEW_RETRY_MS,
  GameAutoReviewClaims
} from './orchestrator-game-auto-review-claims'

const dirs: string[] = []
afterEach(() => {
  for (const dir of dirs.splice(0)) {
    rmSync(dir, { recursive: true, force: true })
  }
})

const T0 = Date.parse('2026-12-01T10:00:00.000Z')
const HEAD = { url: 'https://github.com/org/repo/pull/7', headSha: 'a1b2c3d4e5f6' }

/** One Orca's claims; a second call on the same dir is that Orca after a restart. */
function claimsIn(dir: string, clock: { now: number }) {
  return new GameAutoReviewClaims(
    () => dir,
    () => clock.now
  )
}

function freshDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'orca-auto-review-'))
  dirs.push(dir)
  return dir
}

describe('GameAutoReviewClaims (ORCA-1520)', () => {
  it('gives a head to exactly one of many claims made at once', async () => {
    const claims = claimsIn(freshDir(), { now: T0 })

    const results = await Promise.all([1, 2, 3, 4].map(() => claims.claim(HEAD)))

    expect(results.filter(Boolean)).toHaveLength(1)
  })

  it('keeps the claim through a restart, and frees a head no reviewer started on after 15 min', async () => {
    const dir = freshDir()
    const clock = { now: T0 }
    expect(await claimsIn(dir, clock).claim(HEAD)).toBe(true)

    clock.now = T0 + GAME_AUTO_REVIEW_RETRY_MS - 1
    expect(await claimsIn(dir, clock).claim(HEAD)).toBe(false)
    clock.now = T0 + GAME_AUTO_REVIEW_RETRY_MS
    expect(await claimsIn(dir, clock).claim(HEAD)).toBe(true)
  })

  it('never gives a head again once a reviewer started there, by autoReview or by hand', async () => {
    const dir = freshDir()
    const clock = { now: T0 }
    await claimsIn(dir, clock).claim(HEAD)
    await claimsIn(dir, clock).started({ ...HEAD, url: `${HEAD.url}/` })
    const byHand = { url: HEAD.url, headSha: 'ffffffffffff' }
    await claimsIn(dir, clock).started(byHand)

    clock.now = T0 + 10 * GAME_AUTO_REVIEW_RETRY_MS
    expect(await claimsIn(dir, clock).claim(HEAD)).toBe(false)
    expect(await claimsIn(dir, clock).claim(byHand)).toBe(false)
    expect(await claimsIn(dir, clock).claim({ ...HEAD, headSha: '0123456789ab' })).toBe(true)
    expect(JSON.parse(readFileSync(join(dir, 'auto-review-claims.json'), 'utf8'))).toHaveLength(3)
  })
})

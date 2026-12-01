import { mkdir, readFile } from 'node:fs/promises'
import { join } from 'node:path'
import { durableWriteTempPath, writeFileDurable } from '../durable-file-write'
import { gameReviewUrlKeyOf } from '../../shared/orchestrator-game-review-gate'

/** One autoReview attempt on a PR head; `started` once any reviewer was recorded there. */
export type GameAutoReviewClaim = {
  url: string
  headSha: string
  claimedAt: string
  started?: true
}

/** How long a claim that never started a reviewer holds its head: a refused launch, or a watch that died. */
export const GAME_AUTO_REVIEW_RETRY_MS = 15 * 60_000
const KEPT = 300

const isClaim = (value: unknown): value is GameAutoReviewClaim => {
  const one = value as Partial<GameAutoReviewClaim> | null
  return (
    typeof one?.url === 'string' &&
    typeof one.headSha === 'string' &&
    typeof one.claimedAt === 'string'
  )
}

type Head = { url: string; headSha: string }

const sameHead = (a: Head, b: Head): boolean =>
  gameReviewUrlKeyOf(a.url) === gameReviewUrlKeyOf(b.url) &&
  a.headSha.toLowerCase() === b.headSha.toLowerCase()

/** Whether autoReview may start a reviewer on this head now. */
export function gameAutoReviewClaimableOf(
  claims: readonly GameAutoReviewClaim[],
  head: Head,
  now: number
): boolean {
  const one = claims.find((claim) => sameHead(claim, head))
  return !one || (!one.started && now - Date.parse(one.claimedAt) >= GAME_AUTO_REVIEW_RETRY_MS)
}

/**
 * The autoReview claims of this Orca (ORCA-1520), on disk so a second `game watch --lead` or a
 * restart sees a head already taken; one queue makes each claim atomic within the runtime.
 */
export class GameAutoReviewClaims {
  private claims: Promise<GameAutoReviewClaim[]> | null = null
  private queue: Promise<unknown> = Promise.resolve()

  constructor(
    private readonly dirOf: () => string,
    private readonly now: () => number = Date.now
  ) {}

  read(): Promise<GameAutoReviewClaim[]> {
    this.claims ??= readFile(this.fileOf(), 'utf8')
      .then((text) => {
        const parsed: unknown = JSON.parse(text)
        return Array.isArray(parsed) ? parsed.filter(isClaim) : []
      })
      .catch(() => [])
    return this.claims
  }

  /** True for the one caller that may start a reviewer on this head; false for every other. */
  async claim(head: Head): Promise<boolean> {
    let claimed = false
    await this.change((claims) => {
      const now = this.now()
      if (!gameAutoReviewClaimableOf(claims, head, now)) {
        return claims
      }
      claimed = true
      const kept = claims.filter((one) => !sameHead(one, head))
      return [...kept, { ...head, claimedAt: new Date(now).toISOString() }].slice(-KEPT)
    })
    return claimed
  }

  /** A reviewer recorded on this head, by autoReview or by hand: autoReview never starts another there. */
  started(head: Head): Promise<GameAutoReviewClaim[]> {
    return this.change((claims) => {
      const one = claims.find((claim) => sameHead(claim, head))
      if (one?.started) {
        return claims
      }
      const kept = claims.filter((claim) => claim !== one)
      const claimedAt = one?.claimedAt ?? new Date(this.now()).toISOString()
      return [...kept, { ...head, claimedAt, started: true as const }].slice(-KEPT)
    })
  }

  private change(
    next: (claims: GameAutoReviewClaim[]) => GameAutoReviewClaim[]
  ): Promise<GameAutoReviewClaim[]> {
    const done = this.queue.then(async () => {
      const current = await this.read()
      const changed = next(current)
      if (changed === current) {
        return current
      }
      await mkdir(this.dirOf(), { recursive: true })
      const file = this.fileOf()
      await writeFileDurable(durableWriteTempPath(file), file, JSON.stringify(changed))
      this.claims = Promise.resolve(changed)
      return changed
    })
    this.queue = done.catch(() => undefined)
    return done
  }

  private fileOf(): string {
    return join(this.dirOf(), 'auto-review-claims.json')
  }
}

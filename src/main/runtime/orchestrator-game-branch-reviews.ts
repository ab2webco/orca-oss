import type { GameSourceHealth } from './orchestrator-game-slow-sources'

const LAST_REVIEWS_MAX = 64

/** Why the linked number in the key: it asks for one exact PR, a different question (ORCA-1170). */
export const gameBranchReviewKeyOf = (args: {
  repoSelector: string
  branch: string
  linkedGitHubPR?: number | null
}): string => JSON.stringify([args.repoSelector, args.branch, args.linkedGitHubPR ?? null])

/**
 * How the game finds a worktree's review: its branch first, a known PR number only after a clean
 * miss. Each lookup calls `stale` when it answers a cached review in place of a failed one.
 */
export type GameBranchReviewLookup<T> = {
  byBranch: (stale: () => void) => Promise<T | null>
  byNumber?: (stale: () => void) => Promise<T | null>
}

/**
 * The last answer per branch, so a failed read answers it instead of nothing or a weaker guess.
 * Why the number only after the branch: the renderer's PR cache can still name a closed PR the
 * branch has since replaced with an open one (ORCA-1435).
 */
export class GameBranchReviews<T> {
  private readonly last = new Map<string, T | null>()
  private readonly health = new Map<string, GameSourceHealth>()

  async read(key: string, lookup: GameBranchReviewLookup<T>): Promise<T | null> {
    let stale = false
    const noteStale = () => {
      stale = true
    }
    try {
      const read =
        (await lookup.byBranch(noteStale)) ??
        (lookup.byNumber ? await lookup.byNumber(noteStale) : null)
      this.keep(this.last, key, read)
      this.keep(this.health, key, stale ? 'older' : 'answered')
      return read
    } catch (error) {
      const known = this.last.has(key)
      this.keep(this.health, key, known ? 'older' : 'failed')
      if (known) {
        return this.last.get(key) ?? null
      }
      throw error
    }
  }

  /** How the branch's last lookup went; a branch never read counts as answered. */
  healthOf(key: string): GameSourceHealth {
    return this.health.get(key) ?? 'answered'
  }

  private keep<V>(map: Map<string, V>, key: string, value: V): void {
    map.delete(key)
    map.set(key, value)
    if (map.size > LAST_REVIEWS_MAX) {
      map.delete(map.keys().next().value as string)
    }
  }
}

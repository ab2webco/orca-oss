/** The Team thread as a group chat draws it: replies under the post they answer (ORCA-1754). */
import type { GameTeamPost } from './orchestrator-game-team-thread'
import { gameTeamOwnerQuoteOf } from './orchestrator-game-team-post-subject'

export type GameTeamThreadRow = {
  post: GameTeamPost
  /** Drawn indented under the post it answers. */
  reply: boolean
  /** The post this one answers, when it is in the thread. */
  answered: GameTeamPost | undefined
  /** The person's words this post answers, shown once in the thread and only when they are not above it. */
  quote: string | null
}

// Why a cap: a reply chain from another build could loop.
const CHAIN_MAX = 50

/**
 * Each post with its replies right after it, the conversation with the newest activity last so
 * the thread still follows new posts; the owner's quoted words show the first time only.
 */
export function gameTeamThreadRowsOf(posts: readonly GameTeamPost[]): GameTeamThreadRow[] {
  const byId = new Map(posts.map((post) => [post.id, post]))
  const rootOf = (post: GameTeamPost): GameTeamPost => {
    let root = post
    for (let step = 0; step < CHAIN_MAX && root.replyTo; step += 1) {
      const parent = byId.get(root.replyTo)
      if (!parent || parent === post) {
        break
      }
      root = parent
    }
    return root
  }
  const groups = new Map<string, { posts: GameTeamPost[]; last: number }>()
  posts.forEach((post, index) => {
    const root = rootOf(post)
    const group = groups.get(root.id) ?? { posts: [], last: index }
    group.posts.push(post)
    group.last = index
    groups.set(root.id, group)
  })
  const quoted = new Set<string>()
  return [...groups.entries()]
    .sort((a, b) => a[1].last - b[1].last)
    .flatMap(([rootId, group]) =>
      // Why a copy and sort: the phone's Hermes has no toSorted.
      [...group.posts]
        .sort((a, b) => (a.id === rootId ? -1 : b.id === rootId ? 1 : 0))
        .map((post): GameTeamThreadRow => {
          const answered = post.replyTo ? byId.get(post.replyTo) : undefined
          const words = answered ? null : gameTeamOwnerQuoteOf(post, undefined)
          const quote = words !== null && !quoted.has(words) ? words : null
          if (words !== null) {
            quoted.add(words)
          }
          return { post, reply: post.id !== rootId, answered, quote }
        })
    )
}

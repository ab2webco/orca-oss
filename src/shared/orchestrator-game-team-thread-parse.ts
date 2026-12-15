/** `game.inboxThreads`' Team thread as the desktop and the phone read it from any host build. */
import { z } from 'zod'
import { gameTeamMailAsks } from './orchestrator-game-team-ask'
import { parseGameInboxThreads } from './orchestrator-game-inbox-threads-parse'
import {
  GAME_TEAM_POST_KINDS,
  gameTeamThreadFromThreads,
  type GameTeamPost,
  type GameTeamThread
} from './orchestrator-game-team-thread'

const Author = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('lead') }),
  z.object({ kind: z.literal('member'), ticket: z.string() }),
  z.object({ kind: z.literal('owner') }),
  z.object({ kind: z.literal('other'), label: z.string() })
])

const Post: z.ZodType<GameTeamPost> = z.object({
  id: z.string(),
  at: z.string(),
  author: Author,
  ticket: z.string().nullable(),
  // Why catch: a newer host's post kind this build does not know still shows, as a plain note.
  kind: z.enum(GAME_TEAM_POST_KINDS).catch('note'),
  subject: z.string(),
  body: z.string(),
  waiting: z.boolean(),
  replyTo: z.string().nullable(),
  failure: z
    .object({ kind: z.enum(['rejected', 'failed']), reason: z.string().nullable() })
    .nullable(),
  prs: z.array(z.string()).catch([]),
  relayTo: z.array(z.string()).min(1).optional().catch(undefined),
  lesson: z
    .object({
      kind: z.enum(['failure', 'achievement']),
      count: z.number().int().min(1)
    })
    .optional()
    .catch(undefined),
  options: z.array(z.string()).optional().catch(undefined),
  to: z.array(z.string()).min(1).optional().catch(undefined)
})

// Why: an older host flags a member's acknowledgement as an escalation that waits (ORCA-1754).
function askedOf(post: GameTeamPost): GameTeamPost {
  if (
    (post.kind !== 'blocked' && !post.waiting) ||
    post.author.kind !== 'member' ||
    gameTeamMailAsks({
      kind: post.kind === 'blocked' ? 'escalation' : 'question',
      subject: post.subject,
      body: post.body,
      options: post.options
    })
  ) {
    return post
  }
  return { ...post, kind: post.kind === 'blocked' ? 'note' : post.kind, waiting: false }
}

/** The host's Team thread, or, from a host too old to send one, its per-ticket threads merged. */
export function parseGameTeamThread(raw: unknown): GameTeamThread & { fromThreads: boolean } {
  const result = typeof raw === 'object' && raw !== null ? (raw as Record<string, unknown>) : {}
  const team = result.team
  const posts =
    typeof team === 'object' && team !== null ? (team as Record<string, unknown>).posts : undefined
  if (!Array.isArray(posts)) {
    return { ...gameTeamThreadFromThreads(parseGameInboxThreads(raw)), fromThreads: true }
  }
  // Why per post: one odd post from another build must not blank the thread.
  return {
    posts: posts.flatMap((post: unknown) => {
      const parsed = Post.safeParse(post)
      return parsed.success ? [askedOf(parsed.data)] : []
    }),
    fromThreads: false
  }
}

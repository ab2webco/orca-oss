/** The Team thread's memory chips: what Orca kept from a member's outcome, at the moment it kept it (ORCA-1702). */
import type { GameLesson } from './orchestrator-game-lessons'
import {
  GAME_TEAM_POSTS_MAX,
  type GameTeamPost,
  type GameTeamThread
} from './orchestrator-game-team-thread'

const timeOf = (iso: string): number => {
  const ms = Date.parse(iso)
  return Number.isNaN(ms) ? 0 : ms
}

function postOfLesson(lesson: GameLesson, ticket: string): GameTeamPost {
  return {
    id: `lesson:${lesson.fingerprint}`,
    at: lesson.lastSeen,
    author: { kind: 'member', ticket },
    ticket,
    kind: 'memory',
    subject: '',
    body: lesson.what,
    waiting: false,
    replyTo: null,
    failure: null,
    prs: [],
    lesson: { kind: lesson.kind, count: lesson.count }
  }
}

/**
 * Each lesson kept since the thread's oldest post, on the line of the member it was kept from.
 * Why only members in the thread: a lesson from another lead's member has no line here.
 */
export function gameTeamThreadWithLessons(
  thread: GameTeamThread,
  lessons: readonly GameLesson[]
): GameTeamThread {
  const first = thread.posts[0]
  if (!first) {
    return thread
  }
  const since = timeOf(first.at)
  const members = new Map<string, string>()
  for (const post of thread.posts) {
    if (post.author.kind === 'member') {
      members.set(post.author.ticket.toUpperCase(), post.author.ticket)
    }
  }
  const chips = lessons
    .flatMap((lesson) => {
      const ticket = lesson.ticket ? members.get(lesson.ticket.toUpperCase()) : undefined
      return ticket && !lesson.superseded && timeOf(lesson.lastSeen) >= since
        ? [postOfLesson(lesson, ticket)]
        : []
    })
    .sort((a, b) => timeOf(a.at) - timeOf(b.at))
  if (chips.length === 0) {
    return thread
  }
  const posts: GameTeamPost[] = []
  let next = 0
  for (const post of thread.posts) {
    while (next < chips.length && timeOf(chips[next].at) < timeOf(post.at)) {
      posts.push(chips[next])
      next += 1
    }
    posts.push(post)
  }
  posts.push(...chips.slice(next))
  return { posts: posts.slice(-GAME_TEAM_POSTS_MAX) }
}

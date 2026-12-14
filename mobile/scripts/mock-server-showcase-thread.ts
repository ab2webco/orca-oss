// The showcase lead's Team thread for the Team sheet's Thread tab (ORCA-1702); every name is made up.
// Typed with the host's own thread types, so a shape the phone cannot read fails `pnpm typecheck`.
import type { GameTeamPost, GameTeamThread } from '../../src/shared/orchestrator-game-team-thread'
import { GIT, isShowcaseScenario } from './mock-server-showcase-scenario'
import { createShowcaseInboxThreads } from './mock-server-showcase-inbox'
import type { RpcRequest, RpcRespond, RpcResponse } from './mock-server-rpc-handlers'

const minutesAgo = (minutes: number): string =>
  new Date(Date.now() - minutes * 60_000).toISOString()

const base = {
  subject: '',
  body: '',
  waiting: false,
  replyTo: null,
  failure: null,
  prs: []
} satisfies Partial<GameTeamPost>

const member = (ticket: string) => ({ kind: 'member' as const, ticket })

function showcasePosts(): GameTeamPost[] {
  return [
    {
      ...base,
      id: 'm-21-0',
      at: minutesAgo(120),
      author: { kind: 'lead' },
      ticket: 'LUM-21',
      kind: 'started'
    },
    {
      ...base,
      id: 'm-21-1',
      at: minutesAgo(95),
      author: member('LUM-21'),
      ticket: 'LUM-21',
      kind: 'question',
      subject: 'Question',
      body: 'Keep the brand border on cards in dark mode, or switch to the neutral grey?'
    },
    {
      ...base,
      id: 'm-21-2',
      at: minutesAgo(90),
      author: { kind: 'lead' },
      ticket: 'LUM-21',
      kind: 'note',
      subject: 'Re: Card border in dark mode',
      body: 'Neutral grey; the brand border stays in light mode.',
      replyTo: 'm-21-1'
    },
    {
      ...base,
      id: 'm-25-1',
      at: minutesAgo(41),
      author: member('LUM-25'),
      ticket: 'LUM-25',
      kind: 'blocked',
      subject: 'Upload sandbox missing on CI',
      body: 'The photo upload job has no UPLOAD_SANDBOX_URL secret, so every run fails at setup.'
    },
    {
      ...base,
      id: 'm-25-2',
      at: minutesAgo(35),
      author: { kind: 'lead' },
      ticket: 'LUM-25',
      kind: 'note',
      subject: 'Re: Upload sandbox missing on CI',
      body: 'Use the sandbox URL from the vault entry lumen-uploads and mark the job required.',
      replyTo: 'm-25-1'
    },
    {
      ...base,
      id: 'm-21-3',
      at: minutesAgo(30),
      author: member('LUM-21'),
      ticket: 'LUM-21',
      kind: 'ready',
      subject: 'PR 45 ready',
      body: 'PR 45 is green with screenshots at four widths.',
      prs: [`${GIT}/lumen-app/pull/45`]
    },
    {
      ...base,
      id: 'lesson:achievement:handed to qa',
      at: minutesAgo(29),
      author: member('LUM-21'),
      ticket: 'LUM-21',
      kind: 'memory',
      body: 'Handed to QA: Dark mode ready for review',
      lesson: { kind: 'achievement', count: 2 }
    },
    {
      ...base,
      id: 'm-14-2',
      at: minutesAgo(6),
      author: member('LUM-14'),
      ticket: 'LUM-14',
      kind: 'question',
      subject: 'Cache size for the offline feed',
      body: 'Keep the last 200 posts, or everything from the past 7 days?',
      waiting: true
    }
  ]
}

let posts: GameTeamPost[] = showcasePosts()
let sent = 0

export function showcaseTeamThread(): GameTeamThread {
  return { posts }
}

/** The person's answer to a waiting question: it stops waiting and the lead relays it, as the host does. */
export function replyInShowcaseThread(id: string, text: string): boolean {
  const asked = posts.find((one) => one.id === id && one.waiting)
  if (!asked) {
    return false
  }
  sent += 1
  posts = [
    ...posts.map((one) => (one.id === id ? { ...one, waiting: false } : one)),
    {
      ...base,
      id: `mock-reply-${sent}`,
      at: new Date().toISOString(),
      author: { kind: 'lead' },
      ticket: asked.ticket,
      kind: 'note',
      subject: `Re: ${asked.subject}`,
      body: text,
      replyTo: id
    }
  ]
  return true
}

/** The person's words to the team, as an owner post. */
export function postInShowcaseThread(text: string, ticket: string | null): void {
  sent += 1
  posts = [
    ...posts,
    {
      ...base,
      id: `mock-post-${sent}`,
      at: new Date().toISOString(),
      author: { kind: 'owner' },
      ticket,
      kind: 'note',
      body: text
    }
  ]
}

/** `game.inboxThreads` and the Thread's two writes, as the host answers them; false for any other method. */
export function handleMockTeamThreadRequest(
  request: RpcRequest,
  respond: RpcRespond,
  success: (id: string, result: unknown) => RpcResponse
): boolean {
  if (request.method === 'game.inboxThreads') {
    const empty = { threads: [], waiting: [], answered: [] }
    const threads = isShowcaseScenario ? createShowcaseInboxThreads() : empty
    // Why only when asked: a real host sends its Team thread, and the chips, only to a caller that asks.
    const team = request.params?.team === true
    respond(
      success(request.id, {
        ...threads,
        ...(team ? { team: isShowcaseScenario ? showcaseTeamThread() : { posts: [] } } : {})
      })
    )
    return true
  }
  if (request.method === 'game.ownerReplyToMember') {
    const answered = replyInShowcaseThread(String(request.params?.id), String(request.params?.text))
    respond(
      answered
        ? success(request.id, { mode: 'via-lead', delivered: true })
        : {
            id: request.id,
            ok: false,
            error: { code: 'internal_error', message: 'That question is not waiting any more.' },
            _meta: { runtimeId: 'mock-runtime' }
          }
    )
    return true
  }
  if (request.method === 'game.ownerPost') {
    const ticket = request.params?.ticket
    postInShowcaseThread(String(request.params?.text), typeof ticket === 'string' ? ticket : null)
    respond(success(request.id, { delivered: true }))
    return true
  }
  return false
}

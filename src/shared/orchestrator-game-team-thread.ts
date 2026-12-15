/** The Team thread: a project's orchestration mail as one chat the person reads and answers (ORCA-1702). */
import {
  GAME_OWNER_HANDLE,
  leadWaitingRowsOf,
  payloadOf,
  type GameInboxMail,
  type GameInboxSource
} from './orchestrator-game-inbox'
import {
  failureOf,
  gameInboxAddressesOf,
  gameInboxThreadsOf,
  type GameInboxThreads,
  type GameMessageFailure
} from './orchestrator-game-inbox-threads'
import { gameTeamLeadSenderOf } from './orchestrator-game-team-author'
import { gameTeamMailAsks } from './orchestrator-game-team-ask'
import {
  isRuntimeNotice,
  memberKindOf,
  optionsOf,
  prsOf,
  summaryOf,
  textOf
} from './orchestrator-game-team-post-kind'

export const GAME_TEAM_POST_KINDS = [
  'report',
  'ready',
  'question',
  'blocked',
  'note',
  'started',
  'system',
  'memory'
] as const
export type GameTeamPostKind = (typeof GAME_TEAM_POST_KINDS)[number]

export type GameTeamAuthor =
  | { kind: 'lead' }
  | { kind: 'member'; ticket: string }
  | { kind: 'owner' }
  /** A peer lead's label or a sender outside the team. */
  | { kind: 'other'; label: string }

export type GameTeamPost = {
  id: string
  at: string
  author: GameTeamAuthor
  /** The ticket the post is about; null for words to the whole team. */
  ticket: string | null
  kind: GameTeamPostKind
  subject: string
  body: string
  /** A question still waiting: the person answers it with `game.ownerReplyToMember` and this id. */
  waiting: boolean
  /** The post this one answers, when the mail names it. */
  replyTo: string | null
  failure: GameMessageFailure | null
  /** PR refs (links or numbers) a report named in its envelope. */
  prs: string[]
  /** The lead passing the person's words on: the tickets it sent them to, in place of its own note. */
  relayTo?: string[]
  /** A `memory` post's lesson: what Orca kept from this member's outcome. */
  lesson?: GameTeamLesson
  /** A waiting question's answer choices, as the member or lead offered them. */
  options?: string[]
  /** The tickets whose members the post reached by `@name`, besides the lead (ORCA-1754). */
  to?: string[]
}

export type GameTeamLesson = { kind: 'failure' | 'achievement'; count: number }

export type GameTeamThread = { posts: GameTeamPost[] }

/** `game.inboxThreads`' result: the Team thread only when the caller asked for it. */
export type GameInboxThreadsRead = GameInboxThreads & { team?: GameTeamThread }

// Why 300: a busy day of a team's posts; older mail stays in the per-ticket threads.
export const GAME_TEAM_POSTS_MAX = 300

// Why both: the lead words its relay freely; it either quotes the person or says where it came from.
const RELAY_MARK = /\b(message|words|note) from the (person|owner)\b/i

/** A lead's mail to a member that passes on what the person wrote in the Team thread. */
function isOwnerRelay(body: string, ownerWords: readonly string[]): boolean {
  return (
    RELAY_MARK.test(body) ||
    ownerWords.some((words) => words.trim().length >= 8 && body.includes(words.trim()))
  )
}

/** Every post of the team, oldest first like a chat; mail that is only liveness or bookkeeping stays out. */
export function gameTeamThreadOf(source: GameInboxSource): GameTeamThread {
  const { lead, ticketOf, label, memberOf } = gameInboxAddressesOf(source)
  const waiting = new Set(
    leadWaitingRowsOf(source)
      .filter((row) =>
        gameTeamMailAsks({
          kind: row.type,
          subject: row.subject,
          body: row.body,
          options: optionsOf(payloadOf(row.payload))
        })
      )
      .map((row) => row.id)
  )
  const byId = new Map<string, GameInboxMail>()
  for (const row of [
    ...source.mail,
    ...(source.pendingQuestions ?? []),
    ...(source.ownerReplies ?? [])
  ]) {
    byId.set(row.id, row)
  }
  const rows = [...byId.values()].sort((a, b) => a.sequence - b.sequence)
  const peers = new Set(Object.keys(source.peerLeads ?? {}))
  const byLead = gameTeamLeadSenderOf({
    rows,
    lead,
    isOtherAgent: (handle) => ticketOf.has(handle) || peers.has(handle)
  })
  const seen = new Set<string>()
  const posts: GameTeamPost[] = []
  const relays = new Map<string, GameTeamPost & { relayTo: string[] }>()
  const ownerWords: string[] = []
  // Why: a member's @mention reached others as copies the lead sent; the post names them instead.
  const copiedTo = new Map<string, string[]>()
  for (const row of rows) {
    const mentionOf = payloadOf(row.payload).mentionOf
    const ticket = ticketOf.get(row.to_handle)
    if (typeof mentionOf === 'string' && ticket) {
      copiedTo.set(mentionOf, [...(copiedTo.get(mentionOf) ?? []), ticket])
    }
  }
  for (const row of rows) {
    const payload = payloadOf(row.payload)
    const failure = failureOf(row)
    // Why: a plain heartbeat is liveness; a rejected one is a failure the person should see.
    if (row.type === 'heartbeat' && failure === null) {
      continue
    }
    // Why: the owner's reply or @mention to a member is already in the thread as the words themselves.
    if (
      row.from_handle === GAME_OWNER_HANDLE &&
      (payload.ownerMemberReply !== undefined || payload.ownerMention !== undefined)
    ) {
      continue
    }
    if (typeof payload.mentionOf === 'string') {
      continue
    }
    // Why the recipient: the same words to two members are two posts; a retry to one is one.
    const repeat = `${row.from_handle}\u0000${row.to_handle}\u0000${row.type}\u0000${row.subject}\u0000${row.body}`
    if (seen.has(repeat)) {
      continue
    }
    seen.add(repeat)
    const member = memberOf(row)
    const toTicket = ticketOf.get(row.to_handle) ?? null
    // Why the member too: a lead's send to a member's terminal names its ticket by the dispatch.
    const recipient = toTicket ?? member ?? textOf(payload.ticket)
    if (byLead(row) && row.type !== 'dispatch' && recipient !== null && payload.from !== 'owner') {
      if (isOwnerRelay(row.body, ownerWords)) {
        // Why one line: the lead's note is its instruction to the member, not words for the person.
        const key = `${row.from_handle}\u0000${row.subject}\u0000${row.body}`
        const known = relays.get(key)
        if (known) {
          if (!known.relayTo.includes(recipient)) {
            known.relayTo.push(recipient)
          }
          continue
        }
        const post = {
          id: row.id,
          at: row.created_at,
          ticket: recipient,
          subject: '',
          replyTo: null,
          failure: failureOf(row),
          waiting: false,
          prs: [],
          author: { kind: 'lead' } as const,
          kind: 'note' as const,
          body: '',
          relayTo: [recipient]
        }
        relays.set(key, post)
        posts.push(post)
        continue
      }
    }
    const ticket = member ?? toTicket ?? textOf(payload.ticket)
    const base = {
      id: row.id,
      at: row.created_at,
      ticket,
      subject: row.subject,
      replyTo: row.reply_to ?? (row.thread_id && row.thread_id !== row.id ? row.thread_id : null),
      failure,
      waiting: waiting.has(row.id),
      prs: [] as string[],
      ...(waiting.has(row.id) && optionsOf(payload).length > 0
        ? { options: optionsOf(payload) }
        : {}),
      ...(copiedTo.has(row.id) ? { to: copiedTo.get(row.id) } : {})
    }
    const ownerWords_ =
      row.from_handle === GAME_OWNER_HANDLE
        ? (textOf(payload.text) ?? textOf(payload.answer) ?? row.body)
        : payload.from === 'owner'
          ? textOf(payload.text)
          : null
    if (ownerWords_ !== null) {
      if (row.from_handle === GAME_OWNER_HANDLE && payload.ownerPost === true) {
        ownerWords.push(ownerWords_)
      }
      // Why no subject from the owner handle or a mention: it was written for the lead or member.
      const subject =
        row.from_handle === GAME_OWNER_HANDLE || payload.ownerMention === true ? '' : row.subject
      const mentioned = payload.ownerMention === true && toTicket ? { to: [toTicket] } : {}
      posts.push({
        ...base,
        ...mentioned,
        subject,
        author: { kind: 'owner' },
        kind: 'note',
        body: ownerWords_
      })
      continue
    }
    if (byLead(row)) {
      const kind = row.type === 'dispatch' ? 'started' : 'note'
      // Why no body: a dispatch carries the whole brief; the chat says only that work started.
      posts.push({
        ...base,
        author: { kind: 'lead' },
        kind,
        body: kind === 'started' ? '' : row.body
      })
      continue
    }
    if (member && ticketOf.has(row.from_handle)) {
      const kind = memberKindOf(
        row.type,
        row.subject,
        isRuntimeNotice(row, payload),
        row.body,
        optionsOf(payload)
      )
      posts.push({
        ...base,
        author: { kind: 'member', ticket: member },
        kind,
        body: kind === 'report' ? (summaryOf(payload) ?? row.body) : row.body,
        prs: kind === 'report' || kind === 'ready' ? prsOf(payload) : []
      })
      continue
    }
    posts.push({
      ...base,
      author: { kind: 'other', label: label(row.from_handle) },
      kind: isRuntimeNotice(row, payload) ? 'system' : 'note',
      body: row.body
    })
  }
  return { posts: posts.slice(-GAME_TEAM_POSTS_MAX) }
}

/** An older host sends no Team thread: its per-ticket threads, merged, show the members' side. */
export function gameTeamThreadFromThreads(inbox: GameInboxThreads): GameTeamThread {
  const waiting = new Set(inbox.waiting.map((item) => item.id))
  const posts = inbox.threads
    .flatMap((thread) =>
      thread.messages.map((message): GameTeamPost => {
        const byMember = message.from === thread.ticket
        const kind = byMember
          ? memberKindOf(message.kind, message.subject, false, message.body)
          : message.kind === 'dispatch'
            ? 'started'
            : 'note'
        return {
          id: message.id,
          at: message.at,
          author: byMember
            ? { kind: 'member', ticket: thread.ticket }
            : message.from === 'lead'
              ? { kind: 'lead' }
              : { kind: 'other', label: message.from },
          ticket: thread.ticket,
          kind,
          subject: message.subject,
          body: kind === 'started' ? '' : message.body,
          waiting: waiting.has(message.id),
          replyTo: null,
          failure: message.failure,
          prs: []
        }
      })
    )
    .sort((a, b) => a.at.localeCompare(b.at))
  return { posts: posts.slice(-GAME_TEAM_POSTS_MAX) }
}

export function gameInboxThreadsReadOf(
  source: GameInboxSource | null,
  team: boolean
): GameInboxThreadsRead {
  const threads = source ? gameInboxThreadsOf(source) : { threads: [], waiting: [], answered: [] }
  return team ? { ...threads, team: source ? gameTeamThreadOf(source) : { posts: [] } } : threads
}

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
}

export type GameTeamLesson = { kind: 'failure' | 'achievement'; count: number }

export type GameTeamThread = { posts: GameTeamPost[] }

/** `game.inboxThreads`' result: the Team thread only when the caller asked for it. */
export type GameInboxThreadsRead = GameInboxThreads & { team?: GameTeamThread }

// Why 300: a busy day of a team's posts; older mail stays in the per-ticket threads.
export const GAME_TEAM_POSTS_MAX = 300

const textOf = (value: unknown): string | null =>
  typeof value === 'string' && value.trim() ? value : null

function prsOf(payload: Record<string, unknown>): string[] {
  const envelope = payload.envelope
  const artifacts =
    typeof envelope === 'object' && envelope !== null
      ? (envelope as Record<string, unknown>).artifacts
      : undefined
  return Array.isArray(artifacts)
    ? artifacts.flatMap((one: unknown) => {
        const artifact = (one ?? {}) as Record<string, unknown>
        const ref = textOf(artifact.ref)
        return artifact.kind === 'pr' && ref ? [ref] : []
      })
    : []
}

function summaryOf(payload: Record<string, unknown>): string | null {
  const envelope = payload.envelope
  return typeof envelope === 'object' && envelope !== null
    ? textOf((envelope as Record<string, unknown>).summary)
    : null
}

// Why: these come from Orca itself (setup, silence, deadlines), not from what the member said.
const isRuntimeNotice = (row: GameInboxMail, payload: Record<string, unknown>): boolean =>
  row.from_handle.startsWith('task:') ||
  (row.type === 'status' && (payload.reason !== undefined || payload.setupState !== undefined))

function memberKindOf(type: string, subject: string, notice: boolean): GameTeamPostKind {
  if (notice || type === 'heartbeat') {
    return 'system'
  }
  switch (type) {
    case 'worker_done':
      return 'report'
    case 'merge_ready':
      return 'ready'
    case 'question':
    case 'decision_gate':
      return 'question'
    case 'dispatch':
      return 'started'
    case 'escalation':
      // Why: the brief tells a member whose worker_done Orca refused to resend it as an escalation `report`.
      return subject.trim().toLowerCase() === 'report' ? 'report' : 'blocked'
    default:
      return 'note'
  }
}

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
  const waiting = new Set(leadWaitingRowsOf(source).map((row) => row.id))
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
  for (const row of rows) {
    const payload = payloadOf(row.payload)
    const failure = failureOf(row)
    // Why: a plain heartbeat is liveness; a rejected one is a failure the person should see.
    if (row.type === 'heartbeat' && failure === null) {
      continue
    }
    // Why: the owner's reply to a member is already in the thread as the reply itself.
    if (row.from_handle === GAME_OWNER_HANDLE && payload.ownerMemberReply !== undefined) {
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
    if (byLead(row) && row.type !== 'dispatch' && recipient !== null) {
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
      prs: [] as string[]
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
      // Why no subject from the owner handle: it was written for the lead ("Owner answered …").
      const subject = row.from_handle === GAME_OWNER_HANDLE ? '' : row.subject
      posts.push({ ...base, subject, author: { kind: 'owner' }, kind: 'note', body: ownerWords_ })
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
      const kind = memberKindOf(row.type, row.subject, isRuntimeNotice(row, payload))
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
          ? memberKindOf(message.kind, message.subject, false)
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

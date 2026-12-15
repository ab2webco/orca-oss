/** The Inbox's view of a project's mail: one thread per ticket, what waits on the lead, and what it answered. */
import {
  GAME_OWNER_HANDLE,
  isMemberFailure,
  leadWaitingRowsOf,
  payloadOf,
  stuckReasonOf,
  type GameInboxMail,
  type GameInboxSource,
  type GameStuckReason
} from './orchestrator-game-inbox'
import { gameTeamMailAsks } from './orchestrator-game-team-ask'

const optionsOf = (payload: string | null): string[] => {
  const options = payloadOf(payload).options
  return Array.isArray(options)
    ? options.filter((one): one is string => typeof one === 'string' && one.trim() !== '')
    : []
}

export type GameMessageFailure = { kind: 'rejected' | 'failed'; reason: string | null }

export type GameThreadMessage = {
  id: string
  at: string
  /** `lead`, the ticket, or the raw handle of a sender outside the team. */
  from: string
  to: string
  /** The orchestration message type: question, decision_gate, worker_done, escalation, status… */
  kind: string
  subject: string
  body: string
  failure: GameMessageFailure | null
}

export type GameInboxThread = {
  ticket: string
  /** Oldest first, like a chat. */
  messages: GameThreadMessage[]
  last: string
  waiting: number
}

export type GameWaitingItem = {
  id: string
  ticket: string
  kind: 'question' | 'decision_gate' | 'escalation'
  subject: string
  body: string
  at: string
  /** Who must answer: `lead`, or a peer lead's label. */
  answerer: string
  /** Set only when no reply can settle it, so the Inbox offers Dismiss instead (ORCA-1482). */
  stuck?: GameStuckReason
  /** The choices the member asked with (`ask --options`, a decision gate's labels). */
  options?: string[]
}

export type GameAnsweredItem = {
  id: string
  ticket: string
  kind: 'question' | 'decision_gate'
  question: string
  answer: string
  askedAt: string
  answeredAt: string
  /** The person's own answer from the Inbox: to a waiting question, or replacing the lead's. */
  overriddenBy?: { text: string; at: string }
}

export type GameInboxThreads = {
  /** The thread with the newest message first. */
  threads: GameInboxThread[]
  /** Oldest first: the longest wait leads. */
  waiting: GameWaitingItem[]
  /** Newest answer first. */
  answered: GameAnsweredItem[]
}

// Why: the sheet renders a thread whole; older mail stays in `orca game inbox --ticket`.
export const GAME_THREAD_MESSAGES_MAX = 200
export const GAME_ANSWERED_MAX = 100

export function failureOf(row: GameInboxMail): GameMessageFailure | null {
  const payload = payloadOf(row.payload)
  const rejection = payload._orcaLifecycleRejection
  if (typeof rejection === 'object' && rejection !== null) {
    const reason = (rejection as Record<string, unknown>).reason
    return { kind: 'rejected', reason: typeof reason === 'string' ? reason : null }
  }
  if (!isMemberFailure(row)) {
    return null
  }
  return { kind: 'failed', reason: typeof payload.reason === 'string' ? payload.reason : null }
}

/** Who each address is: `lead`, a ticket, or a peer lead's label; shared by the Inbox and the Team thread. */
export function gameInboxAddressesOf(source: GameInboxSource): {
  lead: ReadonlySet<string>
  ticketOf: ReadonlyMap<string, string>
  label: (handle: string) => string
  memberOf: (row: GameInboxMail) => string | undefined
} {
  const labelOf = new Map<string, string>()
  for (const [handle, label] of Object.entries(source.peerLeads ?? {})) {
    labelOf.set(handle, `lead ${label}`)
  }
  const ticketOf = new Map<string, string>()
  for (const member of source.members) {
    for (const address of member.addresses) {
      labelOf.set(address, member.ticket)
      ticketOf.set(address, member.ticket)
    }
  }
  for (const address of source.leadAddresses) {
    labelOf.set(address, 'lead')
  }
  return {
    lead: new Set(source.leadAddresses),
    ticketOf,
    label: (handle) => labelOf.get(handle) ?? handle,
    // Why the dispatch first: a terminal can host several members over time; a dispatch is one.
    memberOf: (row) => {
      const dispatchId = payloadOf(row.payload).dispatchId
      return (
        (typeof dispatchId === 'string' ? ticketOf.get(`dispatch:${dispatchId}`) : undefined) ??
        ticketOf.get(row.from_handle)
      )
    }
  }
}

export function gameInboxThreadsOf(source: GameInboxSource): GameInboxThreads {
  const { lead, ticketOf, label, memberOf } = gameInboxAddressesOf(source)
  const rows = [...new Map(source.mail.map((row) => [row.id, row])).values()]
    .sort((a, b) => a.sequence - b.sequence)
    // Why: a rejected heartbeat is a failure the person should see; a plain one is only liveness.
    .filter((row) => row.type !== 'heartbeat' || failureOf(row) !== null)

  const askerOf = (row: GameInboxMail): string => memberOf(row) ?? label(row.from_handle)

  const byTicket = new Map<string, GameThreadMessage[]>()
  for (const row of rows) {
    const ticket = memberOf(row) ?? ticketOf.get(row.to_handle)
    if (!ticket) {
      continue
    }
    const thread = byTicket.get(ticket) ?? []
    thread.push({
      id: row.id,
      at: row.created_at,
      from: ticketOf.has(row.from_handle) ? ticket : label(row.from_handle),
      to: label(row.to_handle),
      kind: row.type,
      subject: row.subject,
      body: row.body,
      failure: failureOf(row)
    })
    byTicket.set(ticket, thread)
  }

  // Why the guess only for mail naming no row (ORCA-1481): a reply to a later gate does not answer this one.
  const leadReplyAfter = (gate: GameInboxMail): GameInboxMail | undefined => {
    const ticket = ticketOf.get(gate.from_handle)
    return (
      rows.find((row) => row.reply_to === gate.id) ??
      rows.find(
        (row) =>
          !row.reply_to &&
          row.sequence > gate.sequence &&
          lead.has(row.from_handle) &&
          ticketOf.get(row.to_handle) === ticket
      )
    )
  }
  const gates = rows.filter(
    (row) =>
      row.type === 'decision_gate' && ticketOf.has(row.from_handle) && lead.has(row.to_handle)
  )

  // Why the inbox's own set (ORCA-1482): the Waiting list shows what the watch alerts on, less the
  // person's own answers, which wait for the lead to record and are no question for the person.
  // ORCA-1754: and less what only acknowledges, so the person's Pending holds real asks alone.
  const waitingRows = leadWaitingRowsOf(source).filter(
    (row) =>
      row.from_handle !== GAME_OWNER_HANDLE &&
      gameTeamMailAsks({
        kind: row.type,
        subject: row.subject,
        body: row.body,
        options: optionsOf(row.payload)
      })
  )
  const waitingIds = new Set(waitingRows.map((row) => row.id))
  const stuck = stuckReasonOf(source)
  const waiting = waitingRows.map((row): GameWaitingItem => {
    const reason = stuck(row)
    const options = optionsOf(row.payload)
    return {
      id: row.id,
      ticket: askerOf(row),
      kind: row.type === 'decision_gate' || row.type === 'escalation' ? row.type : 'question',
      subject: row.subject,
      body: row.body,
      at: row.created_at,
      answerer: label(row.to_handle),
      ...(reason ? { stuck: reason } : {}),
      ...(options.length > 0 ? { options } : {})
    }
  })

  const overrideOf = (questionId: string): GameAnsweredItem['overriddenBy'] => {
    // Why the lead's note too: a waiting question the person answered has no other owner mark.
    const latest = rows.findLast((row) => {
      const payload = payloadOf(row.payload)
      return (
        (row.thread_id === questionId && payload.from === 'owner') ||
        (row.from_handle === 'owner' && payload.ownerMemberReply === questionId)
      )
    })
    const text = latest ? payloadOf(latest.payload).text : undefined
    return latest && typeof text === 'string' ? { text, at: latest.created_at } : undefined
  }
  const answeredQuestions = (source.answeredQuestions ?? []).flatMap((row): GameAnsweredItem[] => {
    if (row.answer_body === null || row.answered_at === null) {
      return []
    }
    const overriddenBy = overrideOf(row.id)
    return [
      {
        id: row.id,
        ticket: askerOf(row),
        kind: 'question',
        question: row.body,
        answer: row.answer_body,
        askedAt: row.created_at,
        answeredAt: row.answered_at,
        ...(overriddenBy ? { overriddenBy } : {})
      }
    ]
  })
  const answeredGates = gates.flatMap((gate): GameAnsweredItem[] => {
    const reply = waitingIds.has(gate.id) ? undefined : leadReplyAfter(gate)
    return reply
      ? [
          {
            id: gate.id,
            ticket: askerOf(gate),
            kind: 'decision_gate',
            question: gate.body,
            answer: reply.body,
            askedAt: gate.created_at,
            answeredAt: reply.created_at
          }
        ]
      : []
  })
  const answered = [...answeredQuestions, ...answeredGates]
    .sort((a, b) => b.answeredAt.localeCompare(a.answeredAt))
    .slice(0, GAME_ANSWERED_MAX)

  const threads = [...byTicket].map(
    ([ticket, messages]): GameInboxThread => ({
      ticket,
      messages: messages.slice(-GAME_THREAD_MESSAGES_MAX),
      last: messages.at(-1)?.at ?? '',
      waiting: waiting.filter((item) => item.ticket === ticket).length
    })
  )
  threads.sort((a, b) => b.last.localeCompare(a.last))
  return { threads, waiting, answered }
}

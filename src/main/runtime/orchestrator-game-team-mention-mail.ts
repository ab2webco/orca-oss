/** `@name` in the Team thread reaching a member through its lead's run (ORCA-1754). */
import type { MessageRow } from './orchestration/types'
import type {
  OwnerMemberReplyDb,
  OwnerMemberReplyDeps
} from './orchestrator-game-owner-member-reply'
import type { GameLeadNote } from './orchestrator-game-board'
import { isGameTeamAcknowledgement } from '../../shared/orchestrator-game-team-ask'
import { gameTeamMentionedTickets } from '../../shared/orchestrator-game-team-mentions'
import { clipped } from '../../shared/orchestrator-game-owner-question-notification'

export type GameTeamMentionMember = {
  ticket: string
  name: string | null
  dispatchId: string | null
}

export type GameTeamLeadMail = {
  subject: string
  body: string
  payload: Record<string, unknown>
}

/**
 * Mail from the lead's run to a member, as the lead's own reply travels: relayed first to a live
 * member on a paired host, kept at home for a settled one, woken here for a local one.
 */
export async function sendGameMailAsLead(
  db: OwnerMemberReplyDb,
  deps: Pick<OwnerMemberReplyDeps, 'notify' | 'relayMail'>,
  args: { runId: string; from: string; dispatchId: string; mail: GameTeamLeadMail }
): Promise<MessageRow> {
  const mail = {
    from: args.from,
    subject: args.mail.subject,
    body: args.mail.body,
    type: 'status' as const,
    priority: 'normal' as const,
    threadId: null,
    payload: JSON.stringify(args.mail.payload)
  }
  const to = `dispatch:${args.dispatchId}`
  const federated = db.getFederatedDispatch(args.dispatchId)
  const state = federated && db.getWorkerDispatch(federated.dispatch_id)?.state
  if (federated && (state === 'ready' || state === 'starting')) {
    await deps.relayMail(federated, mail, args.runId)
  }
  const sent = db.insertMessage({ ...mail, threadId: undefined, to, runId: args.runId })
  if (!federated) {
    deps.notify(sent.to_handle, sent.type)
  }
  return sent
}

/** What a member reads when the person writes to it by name in the Team thread. */
export function ownerMentionMail(text: string): GameTeamLeadMail {
  return {
    subject: `The person wrote to you: ${clipped(text, 80)}`,
    body: [
      text,
      '',
      'The person wrote this to you by name in the Team thread; your lead sees it too. Act on it, and answer your lead with `orca orchestration send` when it asks something.'
    ].join('\n'),
    payload: { from: 'owner', text, ownerMention: true }
  }
}

/** What the lead hears once when the person writes to a member by name: no reply is due. */
export function ownerMentionLeadNote(args: {
  ticket: string
  text: string
  messageId: string
}): GameLeadNote {
  return {
    subject: `Owner wrote to ${args.ticket} in the Team thread: ${clipped(args.text, 80)}`,
    body: [
      args.text,
      '',
      `The person wrote this to ${args.ticket} by name and it already reached the member. You stay its coordinator: act only if it changes the plan; no reply is needed.`
    ].join('\n'),
    payload: { ownerMention: args.messageId, ticket: args.ticket, text: args.text }
  }
}

/**
 * The members a member's mail to its lead names with `@name` or `@ticket`, itself left out.
 * An acknowledgement reaches nobody, so two members never thank each other forever.
 */
export function gameTeamMentionTargetsOf(
  message: Pick<MessageRow, 'body' | 'payload'>,
  sender: string,
  members: readonly GameTeamMentionMember[]
): GameTeamMentionMember[] {
  if (!message.body.includes('@') || isGameTeamAcknowledgement(message.body)) {
    return []
  }
  const payload = (() => {
    try {
      return JSON.parse(message.payload ?? '{}') as Record<string, unknown>
    } catch {
      return {}
    }
  })()
  if (payload.mentionOf !== undefined || payload.from === 'owner') {
    return []
  }
  const others = members.filter((one) => one.ticket !== sender && one.dispatchId)
  const tickets = gameTeamMentionedTickets(message.body, others)
  return tickets.flatMap((ticket) => others.filter((one) => one.ticket === ticket).slice(0, 1))
}

/** The copy a mentioned member reads; its lead sent it, and the original stays the lead's. */
export function memberMentionMail(args: {
  from: string
  body: string
  messageId: string
}): GameTeamLeadMail {
  return {
    subject: `${args.from} mentioned you in the Team thread`,
    body: [
      `${args.from} wrote to the team and named you:`,
      '',
      args.body,
      '',
      'Your lead has the original. If it asks you something, answer with `orca orchestration send` to your lead and name them with @. Send nothing back for a thank-you or an acknowledgement.'
    ].join('\n'),
    payload: { mentionOf: args.messageId, from: args.from }
  }
}

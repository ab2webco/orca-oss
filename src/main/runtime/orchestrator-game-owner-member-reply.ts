import type { OrchestrationDb } from './orchestration/db'
import type { FederatedDispatchRow } from './orchestration/types'
import type { FederatedControlMail } from './rpc/methods/orchestration-federated-control-mail'
import type { GameBoardLead, GameLeadNote } from './orchestrator-game-board'
import { gameAnswerRecordLine } from '../../shared/orchestrator-game-owner-answer-note'

export type OwnerMemberReplyDb = Pick<
  OrchestrationDb,
  | 'getCurrentRunForPane'
  | 'getMessageById'
  | 'getQuestion'
  | 'answerQuestion'
  | 'insertMessage'
  | 'getFederatedDispatch'
  | 'getWorkerDispatch'
  | 'enqueueFederationRelay'
>

export type OwnerMemberReplyDeps = {
  notify: (handle: string, type: string) => void
  /** Queues mail for a member on a paired host, as the lead's own reply does; throws why it could not. */
  relayMail: (
    target: FederatedDispatchRow,
    mail: FederatedControlMail,
    runId: string
  ) => Promise<unknown>
  /** Starts the relay that carries a queued answer to the member's host. */
  ensureRelay: (runId: string) => void
}

/** `answered` a waiting question, `override` one the lead had answered, `reply` a gate or other mail. */
export type OwnerMemberReplyMode = 'answered' | 'override' | 'reply'

export type OwnerMemberReply = { mode: OwnerMemberReplyMode; question: string }

export type ReplyToMember = (
  lead: GameBoardLead,
  args: { id: string; text: string }
) => Promise<OwnerMemberReply>

/** The person speaks to a member as the lead does: through the lead's run, so the member treats it as its lead's word. */
export async function replyToMemberAsLead(
  db: OwnerMemberReplyDb,
  deps: OwnerMemberReplyDeps,
  lead: GameBoardLead,
  args: { id: string; text: string }
): Promise<OwnerMemberReply> {
  const run = lead.paneKey ? db.getCurrentRunForPane(lead.paneKey) : undefined
  const message = db.getMessageById(args.id)
  if (!run || !message || message.run_id !== run.id) {
    throw new Error(`Message ${args.id} is not in this lead's run.`)
  }
  const owner = JSON.stringify({
    from: 'owner',
    replyTo: args.id,
    text: args.text
  })
  const question = db.getQuestion(args.id)
  if (question?.status === 'closed') {
    throw new Error('Its member is gone, so the reply was not sent.')
  }
  const to = question ? `dispatch:${question.dispatch_id}` : message.from_handle
  // Why (ORCA-1717): a paired-host member's mail lives at home as dispatch:<id>; written only here, it never reaches the member.
  const federated = to.startsWith('dispatch:')
    ? db.getFederatedDispatch(to.slice('dispatch:'.length))
    : undefined
  if (question?.status === 'pending') {
    const answered = db.answerQuestion({
      messageId: args.id,
      runId: run.id,
      consumerGeneration: run.consumer_generation,
      body: args.text,
      payload: owner
    })
    if (federated) {
      db.enqueueFederationRelay({
        dispatchId: federated.dispatch_id,
        direction: 'to_worker',
        kind: 'reply',
        payload: JSON.stringify({
          questionId: args.id,
          answerMessageId: answered.message.id,
          body: args.text
        })
      })
      deps.ensureRelay(run.id)
    } else {
      deps.notify(answered.message.to_handle, answered.message.type)
    }
    return { mode: 'answered', question: message.body }
  }
  const override = question?.status === 'answered'
  const mail = {
    from: lead.handle,
    subject: override ? `Override: ${message.subject}` : `Re: ${message.subject}`,
    // Why name the earlier answer: the member already acted on it and must know what changed.
    body: override
      ? `The person overrides your lead's answer "${question.answer_body ?? ''}": ${args.text}`
      : args.text,
    type: 'status' as const,
    priority: 'high' as const,
    threadId: args.id,
    payload: owner
  }
  // Why live only: like the lead's reply, words for a settled member stay at home and reopen nothing.
  const state = federated && db.getWorkerDispatch(federated.dispatch_id)?.state
  if (federated && (state === 'ready' || state === 'starting')) {
    await deps.relayMail(federated, mail, run.id)
  }
  const sent = db.insertMessage({ ...mail, to, runId: run.id })
  if (!federated) {
    deps.notify(sent.to_handle, sent.type)
  }
  return { mode: override ? 'override' : 'reply', question: message.body }
}

const clipped = (text: string, max: number): string =>
  text.length > max ? `${text.slice(0, max - 1)}…` : text

/** What the lead hears once, so it records the person's words on the ticket like its own answers. */
export function ownerMemberReplyNote(args: {
  id: string
  ticket: string | null
  text: string
  reply: OwnerMemberReply
  recordOnTicket?: boolean
}): GameLeadNote {
  const on = args.ticket ? ` ${args.ticket}` : ''
  const verb = {
    answered: `answered${on}`,
    override: `overrode your answer${args.ticket ? ` on ${args.ticket}` : ''}`,
    reply: `replied to${on || ' a member'}`
  }[args.reply.mode]
  return {
    subject: `Owner ${verb}: ${clipped(args.reply.question, 80)}`,
    body: [
      `Answer: ${args.text}`,
      `Question: ${args.reply.question}`,
      gameAnswerRecordLine(args.ticket, args.recordOnTicket !== false)
    ].join('\n'),
    payload: {
      ownerMemberReply: args.id,
      mode: args.reply.mode,
      ticket: args.ticket,
      text: args.text
    }
  }
}

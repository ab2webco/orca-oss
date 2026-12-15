/** Who `@name` reaches in a project's Team thread, from the person or from a member (ORCA-1754). */
import type { MessageRow } from './orchestration/types'
import type { OrchestrationDb } from './orchestration/db'
import type {
  OwnerMemberReplyDb,
  OwnerMemberReplyDeps
} from './orchestrator-game-owner-member-reply'
import type { GameBoardCaller, GameBoardLead, GameBoardProject } from './orchestrator-game-board'
import type { GameInboxMail, GameInboxSource } from '../../shared/orchestrator-game-inbox'
import type { GameMemberSession } from '../../shared/orchestrator-game-member-sessions'
import { gameInboxAddressesOf } from '../../shared/orchestrator-game-inbox-threads'
import {
  gameTeamMentionTargetsOf,
  memberMentionMail,
  ownerMentionMail,
  sendGameMailAsLead,
  type GameTeamMentionMember
} from './orchestrator-game-team-mention-mail'

export type GameTeamMentionsDeps = {
  db: () => OwnerMemberReplyDb & Pick<OrchestrationDb, 'getRun'>
  mail: Pick<OwnerMemberReplyDeps, 'notify' | 'relayMail'>
  projectOf: (caller: GameBoardCaller) => Promise<GameBoardProject>
  /** The project's members with the dispatch that reaches each one now. */
  membersOf: (projectKey: string) => Promise<GameTeamMentionMember[]>
  inboxSourceOf: (lead: GameBoardLead) => GameInboxSource
}

/** The saved members a mention can still reach: one with a dispatch that has not ended. */
export function gameTeamMentionMembersOf(
  sessions: readonly GameMemberSession[]
): GameTeamMentionMember[] {
  return sessions.flatMap((one) =>
    one.dispatchId && one.lastState !== 'finished' && one.lastState !== 'failed'
      ? [{ ticket: one.ticket, name: one.name, dispatchId: one.dispatchId }]
      : []
  )
}

const byName = (members: readonly GameTeamMentionMember[], to: string) => {
  const wanted = to.replace(/^@/, '').trim().toLowerCase()
  return members.find(
    (one) => one.ticket.toLowerCase() === wanted || one.name?.toLowerCase() === wanted
  )
}

export class GameTeamMentions {
  constructor(private readonly deps: GameTeamMentionsDeps) {}

  /** Saved members by name, then any other ticket the lead's mail knows, by its newest dispatch. */
  private async membersOf(project: GameBoardProject & { lead: GameBoardLead }) {
    const saved = await this.deps.membersOf(project.key)
    const known = new Set(saved.map((one) => one.ticket))
    const fromMail = this.deps.inboxSourceOf(project.lead).members.flatMap((one) => {
      const dispatch = one.addresses.toReversed().find((address) => address.startsWith('dispatch:'))
      return known.has(one.ticket) || !dispatch
        ? []
        : [{ ticket: one.ticket, name: null, dispatchId: dispatch.slice('dispatch:'.length) }]
    })
    return [...saved, ...fromMail]
  }

  private runOf(lead: GameBoardLead): string {
    const run = lead.paneKey ? this.deps.db().getCurrentRunForPane(lead.paneKey) : undefined
    if (!run) {
      throw new Error('The lead has no run to reach its members through.')
    }
    return run.id
  }

  /** The person writes to one member by name: the words go to it through the lead's run. */
  async mentionMember(
    project: GameBoardProject & { lead: GameBoardLead },
    to: string,
    text: string
  ): Promise<{ id: string; ticket: string }> {
    const runId = this.runOf(project.lead)
    const member = byName(await this.membersOf(project), to)
    if (!member?.dispatchId) {
      throw new Error(`${to} is not a member of this team now, so nothing was sent.`)
    }
    const sent = await sendGameMailAsLead(this.deps.db(), this.deps.mail, {
      runId,
      from: project.lead.handle,
      dispatchId: member.dispatchId,
      mail: ownerMentionMail(text)
    })
    return { id: sent.id, ticket: member.ticket }
  }

  /** A member's mail to its lead that names others: each gets a copy; never throws, never blocks the send. */
  copyMentions(message: MessageRow): void {
    // Why the types: lifecycle mail is no note to the team, as the local send path already skips it.
    if (
      message.type === 'heartbeat' ||
      message.type === 'worker_done' ||
      typeof message.body !== 'string' ||
      !message.body.includes('@') ||
      !message.run_id
    ) {
      return
    }
    void this.copy(message).catch((error: unknown) => {
      console.warn('[orchestrator-game] team mention copy failed', { error })
    })
  }

  private async copy(message: MessageRow): Promise<void> {
    const db = this.deps.db()
    const run = message.run_id ? db.getRun(message.run_id) : undefined
    const leadHandle = run?.coordinator_handle
    if (!run || !leadHandle) {
      return
    }
    if (message.to_handle !== leadHandle && message.to_handle !== `run:${run.id}`) {
      return
    }
    const project = await this.deps.projectOf({ terminalHandle: leadHandle })
    const lead = project.lead
    if (!lead || project.isMember) {
      return
    }
    const { memberOf } = gameInboxAddressesOf(this.deps.inboxSourceOf(lead))
    const sender = memberOf(message as unknown as GameInboxMail)
    if (!sender) {
      return
    }
    const members = await this.membersOf({ ...project, lead })
    const targets = gameTeamMentionTargetsOf(message, sender, members)
    const from = members.find((one) => one.ticket === sender)?.name || sender
    for (const target of targets) {
      await sendGameMailAsLead(db, this.deps.mail, {
        runId: run.id,
        from: leadHandle,
        dispatchId: target.dispatchId!,
        mail: memberMentionMail({ from, body: message.body, messageId: message.id })
      })
    }
  }
}

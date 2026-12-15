import type {
  GameBoardCaller,
  GameBoardLead,
  GameBoardProject,
  GameLeadNote
} from './orchestrator-game-board'
import { clipped } from '../../shared/orchestrator-game-owner-question-notification'
import { ownerMentionLeadNote } from './orchestrator-game-team-mention-mail'

export type GameOwnerPost = {
  text: string
  ticket?: string
  /** A member's ticket the person wrote to by `@name`: it gets the words, the lead a note (ORCA-1754). */
  to?: string
}

/** What the lead hears when the person writes in the Team thread; its reply to this mail shows there too. */
export function gameOwnerPostNote(post: GameOwnerPost): GameLeadNote {
  const ticket = post.ticket?.trim() || null
  return {
    subject: `Owner in the Team thread${ticket ? ` on ${ticket}` : ''}: ${clipped(post.text, 80)}`,
    body: [
      post.text,
      '',
      `The person wrote this in the Team thread${ticket ? ` about ${ticket}` : ''}. Act on it, relay it to the member it names, and answer with \`orca orchestration reply\` to this message so the person reads your answer there.`
    ].join('\n'),
    payload: { ownerPost: true, text: post.text, ticket }
  }
}

/** The person's words to the whole team (ORCA-1702): owner mail to the lead, the thread's one channel. */
export class GameOwnerPoster {
  constructor(
    private readonly deps: {
      projectOf: (caller: GameBoardCaller) => Promise<GameBoardProject>
      tellLead: (lead: GameBoardLead, note: GameLeadNote) => boolean
      /** Sends the person's words to a member through the lead's run; throws why it could not. */
      mentionMember?: (
        project: GameBoardProject & { lead: GameBoardLead },
        ticket: string,
        text: string
      ) => Promise<{ id: string; ticket: string }>
    }
  ) {}

  async post(args: GameBoardCaller & GameOwnerPost): Promise<{ delivered: boolean; to?: string }> {
    const project = await this.deps.projectOf(args)
    if (project.isMember) {
      throw new Error(
        'A member writes to its lead with orca orchestration send, not as the person.'
      )
    }
    if (!project.lead) {
      throw new Error('This project has no live lead to read the Team thread.')
    }
    const to = args.to?.trim()
    if (to && this.deps.mentionMember) {
      const sent = await this.deps.mentionMember({ ...project, lead: project.lead }, to, args.text)
      // Why a note, not a relay: the member has the words; the lead only needs to know they went.
      this.deps.tellLead(
        project.lead,
        ownerMentionLeadNote({ ticket: sent.ticket, text: args.text, messageId: sent.id })
      )
      return { delivered: true, to: sent.ticket }
    }
    const delivered = this.deps.tellLead(
      project.lead,
      gameOwnerPostNote({ text: args.text, ticket: args.ticket })
    )
    if (!delivered) {
      throw new Error("Your message did not reach the lead's inbox.")
    }
    return { delivered }
  }
}

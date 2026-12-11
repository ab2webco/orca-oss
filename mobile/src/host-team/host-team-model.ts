import type {
  GameOwnerQuestion,
  GameOwnerQuestionProject
} from '../../../src/shared/orchestrator-game-owner-questions'
import type { TeamLeadCard } from '../../../src/shared/team-panel-model-types'
import type { HostLeadCaller } from '../hosts/host-team-line'
import type { HostLeadState } from '../hosts/host-team-read'
import {
  leadOwnerQuestionsOf,
  teamLeadViewOf,
  teamWaitingUnaskedOf,
  type TeamLeadView
} from '../team-drawer/team-drawer-model'

/** One live lead on the host, ready for its row on the Team view. */
export type HostLeadEntry = {
  key: string
  caller: HostLeadCaller
  project: string | null
  lead: TeamLeadCard
  view: TeamLeadView
  /** Members waiting on the person with no question of their own: asks the Inbox does not list. */
  waiting: string[]
}

/** One open owner question and the worktree that answers it; null when the host has none for its repo. */
export type HostNeedsYouItem = {
  question: GameOwnerQuestion
  repoName: string
  worktreeId: string | null
}

const asksYou = (entry: HostLeadEntry): boolean =>
  entry.lead.ownerAsk !== null || entry.view.members.some((one) => one.needsYou)

/** The host's live leads; a lead that asks you, or whose member does, comes first. */
export function hostLeadEntriesOf(
  leads: readonly HostLeadState[],
  projects: readonly GameOwnerQuestionProject[],
  now: number
): HostLeadEntry[] {
  const entries = leads.flatMap((one): HostLeadEntry[] => {
    const own = leadOwnerQuestionsOf(projects, one.caller.worktreeId)
    const tickets = new Set(
      own.questions.flatMap((question) => (question.ticket ? [question.ticket.toUpperCase()] : []))
    )
    // Why oldest: the desktop's lead card names its oldest open question.
    const oldest = [...own.questions].sort((a, b) => a.askedAt.localeCompare(b.askedAt))[0]
    const view = teamLeadViewOf(one.state, tickets, oldest ? { ticket: oldest.ticket } : null, now)
    if (!view?.lead) {
      return []
    }
    const waiting = teamWaitingUnaskedOf(view.members, tickets).map((member) => member.name)
    const { caller, project } = one
    return [{ key: caller.paneKey, caller, project, lead: view.lead, view, waiting }]
  })
  return entries
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => Number(asksYou(b.entry)) - Number(asksYou(a.entry)) || a.index - b.index)
    .map(({ entry }) => entry)
}

/** Every open owner question on the host, the longest waiting first. */
export function hostNeedsYouOf(projects: readonly GameOwnerQuestionProject[]): HostNeedsYouItem[] {
  return projects
    .flatMap((project) =>
      project.questions.map((question) => {
        const { repoName, worktreeId } = project
        return { question, repoName, worktreeId }
      })
    )
    .sort((a, b) => a.question.askedAt.localeCompare(b.question.askedAt))
}

/** The open question a waiting member asked, by its ticket; null when it asked none here. */
export function hostQuestionIdOfMember(
  items: readonly HostNeedsYouItem[],
  member: { ticket: string | null }
): string | null {
  const ticket = member.ticket
  const asked = ticket
    ? items.find((one) => one.question.ticket === ticket || one.question.tickets?.includes(ticket))
    : undefined
  return asked?.question.id ?? null
}

/** Every ask on the host: each open question once, plus each waiting member without one. */
export function hostAskCountOf(
  entries: readonly HostLeadEntry[],
  needsYou: readonly HostNeedsYouItem[]
): number {
  return needsYou.length + entries.reduce((sum, entry) => sum + entry.waiting.length, 0)
}

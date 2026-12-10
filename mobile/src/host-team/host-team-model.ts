import type { GameOwnerQuestionProject } from '../../../src/shared/orchestrator-game-owner-questions'
import type { TeamLeadCard } from '../../../src/shared/team-panel-model-types'
import type { HostLeadCaller } from '../hosts/host-team-line'
import type { HostLeadState } from '../hosts/host-team-read'
import {
  leadOwnerQuestionsOf,
  teamLeadViewOf,
  type TeamLeadView
} from '../team-drawer/team-drawer-model'

/** One live lead on the host, ready for its row on the Team view. */
export type HostLeadEntry = {
  key: string
  caller: HostLeadCaller
  project: string | null
  lead: TeamLeadCard
  view: TeamLeadView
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
    const { caller, project } = one
    return [{ key: caller.paneKey, caller, project, lead: view.lead, view }]
  })
  return entries
    .map((entry, index) => ({ entry, index }))
    .sort((a, b) => Number(asksYou(b.entry)) - Number(asksYou(a.entry)) || a.index - b.index)
    .map(({ entry }) => entry)
}

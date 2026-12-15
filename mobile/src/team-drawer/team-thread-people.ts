import type { TeamPrRow } from '../../../src/shared/team-panel-model-types'
import type { GameTeamMentionable } from '../../../src/shared/orchestrator-game-team-mentions'
import type { TeamLeadView } from './team-drawer-model'
import type { TeamThreadPeople } from './TeamThreadPost'

/** Each ticket's member name and PR, matched by the member's pane as the desktop's Thread and PRs tab do. */
export function teamThreadPeopleOf(view: TeamLeadView): TeamThreadPeople {
  const rows = view.work.prs?.kind === 'ready' ? view.work.prs.value.rows : []
  const byTicket = new Map<string, string>()
  const prByTicket = new Map<string, TeamPrRow>()
  for (const member of view.members) {
    if (!member.ticket) {
      continue
    }
    byTicket.set(member.ticket, member.name)
    const pr = rows.find((row) => row.memberKey === member.key)
    if (pr) {
      prByTicket.set(member.ticket, pr)
    }
  }
  return { lead: view.lead?.name ?? null, byTicket, prByTicket }
}

/** The members the composer can name with `@`: each with a ticket, by name (ORCA-1754). */
export function teamThreadMentionablesOf(view: TeamLeadView): GameTeamMentionable[] {
  return view.members.flatMap((one) =>
    one.ticket ? [{ ticket: one.ticket, name: one.name || null }] : []
  )
}

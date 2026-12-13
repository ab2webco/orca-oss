import type { TeamPanelModel, TeamPrRow } from '../../../../shared/team-panel-model-types'
import type { GameTeamThreadPeople } from '@/components/game-inbox/GameTeamThreadView'

/** The lead's and each ticket's member's face and name, for the Team thread's posts. */
export function teamThreadPeopleOf(model: TeamPanelModel): GameTeamThreadPeople {
  if (model.kind !== 'team') {
    return { lead: null, byTicket: new Map(), prByTicket: new Map() }
  }
  const { lead } = model
  const rows = model.prs?.kind === 'ready' ? model.prs.value.rows : []
  // Why by pane: the PRs tab ties each row to its member the same way (memberKey).
  const prOf = (paneKey: string): TeamPrRow | undefined =>
    rows.find((row) => row.memberKey === paneKey)
  return {
    // Why no name for a default lead: the thread then says "Lead", not the setup placeholder.
    lead: {
      role: 'lead',
      key: 'lead',
      characterKey: lead.characterKey,
      name: lead.isNameDefault ? '' : lead.name
    },
    byTicket: new Map(
      model.members.flatMap((member) =>
        member.ticket
          ? [
              [
                member.ticket.identifier,
                {
                  role: 'member' as const,
                  key: member.paneKey,
                  characterKey: member.characterKey,
                  name: member.name
                }
              ]
            ]
          : []
      )
    ),
    prByTicket: new Map(
      model.members.flatMap((member) => {
        const pr = member.ticket ? prOf(member.paneKey) : undefined
        return member.ticket && pr ? [[member.ticket.identifier, pr]] : []
      })
    )
  }
}

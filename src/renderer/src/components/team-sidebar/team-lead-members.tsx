import React, { useMemo } from 'react'
import { useNow } from '@/components/dashboard/useNow'
import { useLocalHostName } from '@/lib/use-local-host-name'
import { teamQueueEntriesOf } from '@/components/team-panel/team-panel-queue-section'
import { useTeamSceneStyle } from '@/components/team-scene/use-team-scene-style'
import { useSidebarTeamLook } from '@/components/sidebar/sidebar-team-roster'
import type { TeamMachine, TeamPanelGameModel } from '../../../../shared/team-panel-model-types'
import { teamMemberSelectionOf, teamSidebarHostGroups } from './team-sidebar-model'
import { useTeamSidebarStore } from './team-sidebar-store'
import { selectTeamSidebarRow } from './team-sidebar-follow'
import { useRestoreTeamSelection } from './use-restore-team-selection'
import { openLeadTab } from './team-sidebar-lead-home'
import { TeamSidebarQueueLink } from './team-sidebar-home-links'
import { TeamSidebarAgents } from './team-sidebar-sections'
import { AgentFacePainter } from './agent-face-painter'

const NO_MACHINES: readonly TeamMachine[] = []

/**
 * A lead's members by host, then its merge queue: under the lead's own workspace in the one list, or
 * atop it with the lead when that workspace is not listed here (ORCA-1783).
 */
export function TeamLeadMembers({
  team,
  showLead
}: {
  team: TeamPanelGameModel
  /** True atop the list, where no workspace card names the lead. */
  showLead: boolean
}): React.JSX.Element {
  const look = useSidebarTeamLook()
  const now = useNow(30_000)
  const localHostName = useLocalHostName()
  const style = useTeamSceneStyle()
  const selection = useTeamSidebarStore((s) => s.selection)
  const { lead } = team
  useRestoreTeamSelection(lead)
  const groups = useMemo(
    () => teamSidebarHostGroups(team.members, localHostName),
    [team.members, localHostName]
  )
  const leadRef = { paneKey: lead.paneKey, worktreeId: lead.worktreeId }
  const selectedPaneKey = selection && selection.kind !== 'project' ? selection.paneKey : null
  const body = (
    <>
      <TeamSidebarAgents
        lead={lead}
        showLead={showLead}
        heading={showLead}
        groups={groups}
        look={look}
        now={now}
        selectedPaneKey={selectedPaneKey}
        machines={team.machines?.kind === 'ready' ? team.machines.value : NO_MACHINES}
        onSelectLead={() =>
          selectTeamSidebarRow({ kind: 'lead', paneKey: lead.paneKey, worktreeId: lead.worktreeId })
        }
        onSelectMember={(card) => selectTeamSidebarRow(teamMemberSelectionOf(card))}
      />
      {/* Why PRs: the queue's order is part of the project's PRs, whose one home is that tab. */}
      <TeamSidebarQueueLink
        count={teamQueueEntriesOf(team).length}
        onOpen={() => openLeadTab(leadRef, 'agent-prs')}
      />
    </>
  )
  // Why the scene's painter: in the Game look the rows' faces match the lead's Home.
  return look === 'game' ? (
    <AgentFacePainter team={team} style={style}>
      {body}
    </AgentFacePainter>
  ) : (
    body
  )
}

const stop = (event: React.SyntheticEvent): void => event.stopPropagation()

/** The members inside the lead's workspace card, whose click opens the lead and whose drag moves it. */
export function WorktreeCardTeamMembers({ team }: { team: TeamPanelGameModel }): React.JSX.Element {
  return (
    <div
      data-sidebar-team-members=""
      onPointerDown={stop}
      onClick={stop}
      onDoubleClick={stop}
      onKeyDown={stop}
      onDragStart={(event) => {
        event.preventDefault()
        event.stopPropagation()
      }}
    >
      <TeamLeadMembers team={team} showLead={false} />
    </div>
  )
}

import React, { useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { cn } from '@/lib/utils'
import { useAppStore } from '@/store'
import { translate } from '@/i18n/i18n'
import { SidebarTeamAgentRow } from '@/components/sidebar/SidebarTeamAgentRow'
import { sidebarTeamRowActivity } from '@/components/sidebar/sidebar-team-row-lines'
import { useTeamPanelLook } from '@/components/team-panel/use-team-panel-look'
import { LOCAL_EXECUTION_HOST_ID, type ExecutionHostId } from '../../../../shared/execution-host'
import type { GamePanelLook } from '../../../../shared/orchestrator-game-panel'
import type { TeamMemberCard } from '../../../../shared/team-panel-model-types'
import { teamMemberOrder } from '../../../../shared/team-member-shown-state'
import type { TeamSidebarLeadRow } from './team-sidebar-leads'
import { teamSidebarLeadMemberLines } from './team-sidebar-live'
import { ROW_BUTTON } from './team-sidebar-row-classes'
import { selectTeamSidebarRow } from './team-sidebar-follow'
import type { TeamSidebarSelection } from './team-sidebar-model'

const NOTE = 'truncate py-0.5 pl-6 pr-2 text-[11.5px] leading-4 text-muted-foreground'

/** Another lead's members this window sees, as the open team's cards; offline, none reads live. */
export function useTeamSidebarLeadMemberCards(lead: TeamSidebarLeadRow): TeamMemberCard[] {
  const lines = useAppStore(
    useShallow((s) =>
      lead.paneKey
        ? teamSidebarLeadMemberLines(
            s.agentStatusByPaneKey.values(),
            s.tabsByWorktree,
            lead.paneKey,
            lead.offline
          )
        : []
    )
  )
  return useMemo(
    () => lines.map((line) => JSON.parse(line) as TeamMemberCard).sort(teamMemberOrder),
    [lines]
  )
}

/**
 * Another project's member, selected as the open team's are: its row takes the highlight and its
 * Home opens once its project's team is read; a paired host's member keeps its host (ORCA-1783).
 */
function teamSidebarLeadMemberSelectionOf(
  card: Pick<TeamMemberCard, 'paneKey' | 'worktreeId'>,
  hostId: string
): TeamSidebarSelection {
  return {
    kind: 'member',
    paneKey: card.paneKey,
    worktreeId: card.worktreeId,
    ...(hostId === LOCAL_EXECUTION_HOST_ID ? {} : { executionHostId: hostId as ExecutionHostId })
  }
}

function MemberRow({
  card,
  hostId,
  look,
  now
}: {
  card: TeamMemberCard
  hostId: string
  look: GamePanelLook
  now: number
}): React.JSX.Element {
  const row = { role: 'member' as const, card }
  return (
    <button
      type="button"
      data-team-sidebar-lead-member={card.paneKey}
      disabled={card.worktreeId === null}
      onClick={() => selectTeamSidebarRow(teamSidebarLeadMemberSelectionOf(card, hostId))}
      className={cn(ROW_BUTTON, 'pl-6')}
    >
      {/* Why the open team's row: a member reads the same whether its project is open or not (ORCA-1783). */}
      <SidebarTeamAgentRow
        row={row}
        look={look}
        showPr
        now={now}
        since={card.since}
        child
        lines={{ activity: sidebarTeamRowActivity(row), extra: null }}
      />
    </button>
  )
}

/**
 * Another project's team, open in the Team list: each member this window sees, and how many more
 * its host counts that no row here shows (ORCA-1783).
 */
export function TeamSidebarLeadMembers({
  lead,
  cards,
  now
}: {
  lead: TeamSidebarLeadRow
  cards: readonly TeamMemberCard[]
  now: number
}): React.JSX.Element {
  const look = useTeamPanelLook({ background: true })
  const unseen = Math.max(0, (lead.team?.members ?? 0) - cards.length)
  return (
    <div data-team-sidebar-lead-members={lead.key} className="flex flex-col pb-1">
      {cards.map((card) => (
        <MemberRow key={card.paneKey} card={card} hostId={lead.hostId} look={look} now={now} />
      ))}
      {unseen > 0 ? (
        <span data-team-sidebar-lead-unseen={unseen} className={NOTE}>
          {translate('teamSidebar.teams.unseen', '{{count}} more not shown here', {
            count: unseen
          })}
        </span>
      ) : null}
      {cards.length === 0 && unseen === 0 ? (
        <span data-team-sidebar-lead-no-agents="" className={NOTE}>
          {translate('teamSidebar.teams.noAgents', 'No agents')}
        </span>
      ) : null}
    </div>
  )
}

import React, { useMemo } from 'react'
import { useShallow } from 'zustand/react/shallow'
import { cn } from '@/lib/utils'
import { useAppStore } from '@/store'
import { translate } from '@/i18n/i18n'
import { activateWorktreeAgentTab } from '@/components/sidebar/worktree-agent-row-actions'
import { TEAM_CHILD_CONNECTOR_CLASS } from '@/components/sidebar/SidebarTeamAgentRow'
import {
  teamAgeLabel,
  teamAgeText,
  teamConditionText
} from '@/components/team-panel/team-card-text'
import { parsePaneKey } from '../../../../shared/stable-pane-id'
import { LOCAL_EXECUTION_HOST_ID, type ExecutionHostId } from '../../../../shared/execution-host'
import type { TeamStatus } from '../../../../shared/team-panel-model-types'
import { AgentAvatar } from './AgentAvatar'
import type { TeamSidebarLeadRow } from './team-sidebar-leads'
import { teamSidebarLeadMemberLines, type TeamSidebarLeadMember } from './team-sidebar-live'
import { ROW_BUTTON } from './team-sidebar-row-classes'

const NOTE = 'truncate py-0.5 pl-6 pr-2 text-[11.5px] leading-4 text-muted-foreground'

const TONE: Record<TeamSidebarLeadMember['state'], TeamStatus> = {
  working: 'working',
  blocked: 'attention',
  waiting: 'attention',
  done: 'idle'
}

function stateText(state: TeamSidebarLeadMember['state']): string {
  return state === 'working'
    ? teamConditionText('working')
    : state === 'done'
      ? teamConditionText('idle')
      : teamConditionText('waiting')
}

function MemberRow({
  member,
  hostId,
  now
}: {
  member: TeamSidebarLeadMember
  hostId: string
  now: number
}): React.JSX.Element {
  const tabId = parsePaneKey(member.paneKey)?.tabId ?? null
  const asks = TONE[member.state] === 'attention'
  const ageLabel = teamAgeLabel(member.since, now)
  return (
    <button
      type="button"
      data-team-sidebar-lead-member={member.paneKey}
      disabled={tabId === null}
      onClick={() =>
        tabId &&
        activateWorktreeAgentTab(
          member.worktreeId,
          tabId,
          member.paneKey,
          // Why only a remote host: this computer's worktrees activate as they always have.
          hostId === LOCAL_EXECUTION_HOST_ID ? undefined : (hostId as ExecutionHostId)
        )
      }
      className={cn(ROW_BUTTON, 'flex flex-col py-0.5 pl-6')}
    >
      <span
        className={cn(
          'relative flex h-6 w-full min-w-0 items-center gap-[7px] text-[12.5px]',
          TEAM_CHILD_CONNECTOR_CLASS
        )}
      >
        <AgentAvatar
          who={{ role: 'member', key: member.paneKey, characterKey: null, name: member.name }}
          status={TONE[member.state]}
          size={20}
        />
        <b className="min-w-0 flex-1 truncate font-medium text-foreground">{member.name}</b>
        <span
          title={ageLabel}
          aria-label={ageLabel}
          className="shrink-0 text-[11px] tabular-nums text-muted-foreground"
        >
          {teamAgeText(member.since, now)}
        </span>
      </span>
      <span
        data-team-row-part="act"
        className={cn(
          '-mt-1 truncate pl-[27px] text-[11.5px] leading-4',
          asks ? 'text-agent-question-text' : 'text-muted-foreground'
        )}
      >
        {stateText(member.state)}
      </span>
    </button>
  )
}

/**
 * Another project's team, open in the Team list: each member this window sees, and how many more
 * its host counts that no row here shows (ORCA-1783).
 */
export function TeamSidebarLeadMembers({
  lead,
  now
}: {
  lead: TeamSidebarLeadRow
  now: number
}): React.JSX.Element {
  const lines = useAppStore(
    useShallow((s) =>
      lead.paneKey
        ? teamSidebarLeadMemberLines(
            s.agentStatusByPaneKey.values(),
            s.tabsByWorktree,
            lead.paneKey
          )
        : []
    )
  )
  const members = useMemo(
    () => lines.map((line) => JSON.parse(line) as TeamSidebarLeadMember),
    [lines]
  )
  const unseen = Math.max(0, (lead.team?.members ?? 0) - members.length)
  return (
    <div data-team-sidebar-lead-members={lead.key} className="flex flex-col pb-1">
      {members.map((member) => (
        <MemberRow key={member.paneKey} member={member} hostId={lead.hostId} now={now} />
      ))}
      {unseen > 0 ? (
        <span data-team-sidebar-lead-unseen={unseen} className={NOTE}>
          {translate('teamSidebar.teams.unseen', '{{count}} more not shown here', {
            count: unseen
          })}
        </span>
      ) : null}
      {members.length === 0 && unseen === 0 ? (
        <span data-team-sidebar-lead-no-agents="" className={NOTE}>
          {translate('teamSidebar.teams.noAgents', 'No agents')}
        </span>
      ) : null}
    </div>
  )
}

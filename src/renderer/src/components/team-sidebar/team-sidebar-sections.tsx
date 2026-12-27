import { TEAM_ROW_LIT_CLASS, useTeamSceneHoverRow } from '@/components/team-scene/team-scene-hit'
import React from 'react'
import { useAgentHomePaneKey } from './team-sidebar-lead-home'
import { cn } from '@/lib/utils'
import { useAppStore } from '@/store'
import { translate } from '@/i18n/i18n'
import { useShortcutKeyComboDetails, type ShortcutKeyComboDetails } from '@/hooks/useShortcutLabel'
import { ShortcutKeyCombo } from '@/components/ShortcutKeyCombo'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { SidebarTeamAgentRow } from '@/components/sidebar/SidebarTeamAgentRow'
import {
  sidebarTeamRowActivity,
  type SidebarTeamRowLines
} from '@/components/sidebar/sidebar-team-row-lines'
import {
  useSidebarTeamRowSince,
  type SidebarTeamRow
} from '@/components/sidebar/sidebar-team-roster'
import type { GamePanelLook } from '../../../../shared/orchestrator-game-panel'
import type {
  TeamLeadCard,
  TeamMachine,
  TeamMemberCard
} from '../../../../shared/team-panel-model-types'
import {
  teamSidebarLeadBranch,
  teamSidebarLeadRowCard,
  type TeamSidebarHostGroup
} from './team-sidebar-model'
import { TeamSidebarMemberActions } from './TeamSidebarMemberActions'
import { TeamSidebarHostHeader, teamMachineOfGroup } from './team-sidebar-host-header'
import { TeamSidebarNoAgents } from './team-sidebar-no-agents'
import { TeamSidebarTeamRow } from './team-sidebar-team-row'
import { teamAgentMarkOf, teamAgentToneOf } from '@/components/team-panel/team-agent-status'

import { ROW_BUTTON, ROW_CURRENT } from './team-sidebar-row-classes'
import { workingMemberCount } from '../../../../shared/team-member-shown-state'

export { ROW_BUTTON, ROW_CURRENT }

type SectionShortcut = { combo: ShortcutKeyComboDetails | undefined; title: string }

function ShortcutKeys({ combo }: { combo: ShortcutKeyComboDetails }): React.JSX.Element {
  return (
    <ShortcutKeyCombo
      keys={combo.keys}
      doubleTap={combo.doubleTap}
      keyCapClassName="min-w-4 px-1 py-0 text-[10px] shadow-none"
    />
  )
}

const NO_SHORTCUTS: readonly SectionShortcut[] = []

export function TeamSidebarSectionLabel({
  title,
  count,
  shortcuts = NO_SHORTCUTS
}: {
  title: string
  /** A number, or `12 of 55` while a filter is on. */
  count?: number | string
  /** The section's shortcuts, each named with its keys in the title's tooltip. */
  shortcuts?: readonly SectionShortcut[]
}): React.JSX.Element {
  const shown = shortcuts.filter(
    (item): item is { combo: ShortcutKeyComboDetails; title: string } => item.combo !== undefined
  )
  const label = <span className="truncate">{title}</span>
  // Why only in a tooltip: keys drawn beside every heading read as clutter (ORCA-1783).
  return (
    <h3 className="flex items-center gap-1.5 px-3 pb-1 pt-3 text-xs font-medium text-muted-foreground">
      {shown.length > 0 ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <span data-team-sidebar-shortcut="" className="truncate">
              {title}
            </span>
          </TooltipTrigger>
          <TooltipContent side="top" sideOffset={4} className="flex flex-col gap-1">
            {shown.map((item) => (
              <span key={item.title} className="flex items-center justify-between gap-3">
                {item.title}
                <ShortcutKeys combo={item.combo} />
              </span>
            ))}
          </TooltipContent>
        </Tooltip>
      ) : (
        label
      )}
      {count !== undefined ? <span className="tabular-nums">{count}</span> : null}
    </h3>
  )
}

/** Go to lead's keys for a section heading: the shortcut cycles every lead, so no one row owns it. */
export function useGoToLeadShortcut(): readonly SectionShortcut[] {
  const [leadKeys] = useShortcutKeyComboDetails('team.goToLead')
  return [{ combo: leadKeys, title: translate('teamSidebar.shortcut.lead', 'Go to the lead') }]
}

/**
 * The lead row's tooltip: Go to the lead with its keys, which lived on the Team heading, and the
 * account it runs on, which with several Claude accounts the owner must be able to see (ORCA-1783).
 */
function LeadHint({
  shortcuts,
  account,
  branch
}: {
  shortcuts: readonly SectionShortcut[]
  account: string | null
  /** The lead's branch when it is off the main checkout. */
  branch: string | null
}): React.JSX.Element {
  return (
    <>
      {shortcuts.map((item) =>
        item.combo ? (
          <span key={item.title} className="flex items-center justify-between gap-3">
            {item.title}
            <ShortcutKeys combo={item.combo} />
          </span>
        ) : null
      )}
      {account ? <span>{account}</span> : null}
      {branch ? <span className="font-mono">{branch}</span> : null}
    </>
  )
}

function AgentRowButton({
  row,
  look,
  now,
  current,
  child,
  onSelect,
  actions = null,
  activity = sidebarTeamRowActivity(row)
}: {
  row: SidebarTeamRow
  look: GamePanelLook
  now: number
  current: boolean
  child: boolean
  onSelect: () => void
  /** One-click actions shown on hover, focus and selection; a sibling, since a button cannot nest one. */
  actions?: React.ReactNode
  /** The line under the name; null leaves it out. */
  activity?: SidebarTeamRowLines['activity']
}): React.JSX.Element {
  const since = useSidebarTeamRowSince(row)
  const { lit, rowProps } = useTeamSceneHoverRow<HTMLDivElement>(
    row.role === 'lead' ? 'lead' : row.card.paneKey
  )
  return (
    <div {...rowProps} className="group/row relative">
      <button
        type="button"
        data-team-sidebar-agent={row.card.paneKey}
        data-current={current ? 'true' : undefined}
        onClick={onSelect}
        data-team-card-lit={lit ? '' : undefined}
        className={cn(
          ROW_BUTTON,
          child && 'pl-6',
          current && ROW_CURRENT,
          lit && TEAM_ROW_LIT_CLASS
        )}
      >
        <SidebarTeamAgentRow
          row={row}
          look={look}
          showPr
          now={now}
          since={since}
          child={child}
          lines={{ activity, extra: null }}
          actionSlot={actions ? (current ? 'always' : 'hover') : null}
        />
      </button>
      {actions ? (
        <div
          className={cn(
            'absolute bottom-1 right-2 w-16 justify-end [&_a]:h-4 [&_button]:h-4',
            current ? 'flex' : 'hidden group-focus-within/row:flex group-hover/row:flex'
          )}
        >
          {actions}
        </div>
      ) : null}
    </div>
  )
}

export function TeamSidebarAgents({
  lead,
  leadState,
  projectName,
  open,
  onToggle,
  questionCount,
  groups,
  look,
  now,
  selectedPaneKey,
  machines,
  onSelectLead,
  onSelectMember
}: {
  lead: TeamLeadCard
  /** The lead's state line, the one its Home says (ORCA-1783). */
  leadState: string
  /** The open project's name, the team row's title. */
  projectName: string
  /** The team shows its members (ORCA-1783). */
  open: boolean
  onToggle: () => void
  /** Open owner questions, counted with the members that need the person. */
  questionCount: number
  groups: readonly TeamSidebarHostGroup[]
  look: GamePanelLook
  now: number
  selectedPaneKey: string | null
  /** The hosts' readings, for each host heading's load. */
  machines: readonly TeamMachine[]
  onSelectLead: () => void
  onSelectMember: (card: TeamMemberCard) => void
}): React.JSX.Element {
  const memberCount = groups.reduce((sum, group) => sum + group.members.length, 0)
  const homePaneKey = useAgentHomePaneKey()
  const goToLead = useGoToLeadShortcut()
  const leadOnMain = useAppStore((s) =>
    lead.worktreeId ? (s.getKnownWorktreeById(lead.worktreeId)?.isMainWorktree ?? null) : null
  )
  const leadSince = useSidebarTeamRowSince({ role: 'lead', card: lead })
  const onlyHere = groups.length === 1 && groups[0].key === 'local'
  const members = groups.flatMap((group) => group.members)
  const counts = {
    working: workingMemberCount(members),
    needsYou:
      members.filter((card) => card.needsYou || card.status === 'attention').length + questionCount
  }
  const rowCard = teamSidebarLeadRowCard(lead)
  const branch = teamSidebarLeadBranch(lead.branch, leadOnMain)
  // Why no heading: the Leads heading above already names the list (ORCA-1783).
  return (
    <section data-team-sidebar-section="team" className="pt-1.5">
      <div className="flex flex-col px-1">
        <TeamSidebarTeamRow
          projectName={projectName}
          leadName={look === 'game' ? lead.name : null}
          face={{
            characterKey: lead.characterKey,
            name: lead.name,
            status: teamAgentToneOf({ role: 'lead', card: rowCard }),
            dot: teamAgentMarkOf({ role: 'lead', card: rowCard })
          }}
          state={leadState}
          note={null}
          since={leadSince}
          now={now}
          counts={counts}
          current={selectedPaneKey === lead.paneKey}
          open={open}
          onToggle={onToggle}
          onSelect={onSelectLead}
          selectData={{ 'data-team-sidebar-agent': lead.paneKey, 'data-sidebar-team-row': 'lead' }}
          sceneKey="lead"
          hint={
            goToLead.some((item) => item.combo) || lead.account?.email || branch ? (
              <LeadHint
                shortcuts={goToLead}
                account={lead.account?.email ?? null}
                branch={branch}
              />
            ) : null
          }
        >
          {memberCount === 0 ? <TeamSidebarNoAgents leadKey={lead.paneKey} /> : null}
          {groups.map((group) => (
            <div key={group.key} data-team-sidebar-host={group.key} className="flex flex-col">
              {/* Why: with every member on this machine a host heading only repeats it (ORCA-1783). */}
              {onlyHere ? null : (
                <TeamSidebarHostHeader
                  group={group}
                  machine={teamMachineOfGroup(group.key, machines)}
                />
              )}
              {group.members.map((card) => (
                <AgentRowButton
                  key={card.paneKey}
                  row={{ role: 'member', card }}
                  look={look}
                  now={now}
                  current={selectedPaneKey === card.paneKey}
                  child
                  onSelect={() => onSelectMember(card)}
                  // Why: the heading already reads Offline; "Host unreachable" under it said it twice (ORCA-1783).
                  activity={!group.reachable && card.condition === 'unreachable' ? null : undefined}
                  // Why: with its Home open, the header holds these; one action, one place (ORCA-1652).
                  actions={
                    homePaneKey === card.paneKey ? null : (
                      <TeamSidebarMemberActions card={card} offline={!group.reachable} />
                    )
                  }
                />
              ))}
            </div>
          ))}
        </TeamSidebarTeamRow>
      </div>
    </section>
  )
}

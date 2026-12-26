import { TEAM_ROW_LIT_CLASS, useTeamSceneHoverRow } from '@/components/team-scene/team-scene-hit'
import React from 'react'
import { useAgentHomePaneKey } from './team-sidebar-lead-home'
import { cn } from '@/lib/utils'
import { useAppStore } from '@/store'
import { Button } from '@/components/ui/button'
import { translate } from '@/i18n/i18n'
import { useShortcutKeyComboDetails, type ShortcutKeyComboDetails } from '@/hooks/useShortcutLabel'
import { ShortcutKeyCombo } from '@/components/ShortcutKeyCombo'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { SidebarTeamAgentRow } from '@/components/sidebar/SidebarTeamAgentRow'
import { sidebarTeamRowActivity } from '@/components/sidebar/sidebar-team-row-lines'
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
import { teamSidebarLeadBranch, type TeamSidebarHostGroup } from './team-sidebar-model'
import { TeamSidebarMemberActions } from './TeamSidebarMemberActions'
import { TeamSidebarHostHeader, teamMachineOfGroup } from './team-sidebar-host-header'

export const ROW_BUTTON =
  'relative w-full rounded-md px-2 text-left transition-colors hover:bg-worktree-sidebar-foreground/8 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-worktree-sidebar-ring'
export const ROW_CURRENT = 'bg-worktree-sidebar-accent text-worktree-sidebar-accent-foreground'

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
  account
}: {
  shortcuts: readonly SectionShortcut[]
  account: string | null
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
  leadBranch,
  hint = null
}: {
  row: SidebarTeamRow
  look: GamePanelLook
  now: number
  current: boolean
  child: boolean
  onSelect: () => void
  /** One-click actions shown on hover, focus and selection; a sibling, since a button cannot nest one. */
  actions?: React.ReactNode
  /** The lead row's branch, or none: given, the lead draws plain (ORCA-1783). */
  leadBranch?: string | null
  /** The row's tooltip: the lead's Go to the lead keys and its account. */
  hint?: React.ReactNode
}): React.JSX.Element {
  const since = useSidebarTeamRowSince(row)
  const account = row.role === 'lead' ? (row.card.account?.email ?? null) : null
  const { lit, rowProps } = useTeamSceneHoverRow<HTMLDivElement>(
    row.role === 'lead' ? 'lead' : row.card.paneKey
  )
  const button = (
    <button
      type="button"
      data-team-sidebar-agent={row.card.paneKey}
      data-current={current ? 'true' : undefined}
      onClick={onSelect}
      data-team-card-lit={lit ? '' : undefined}
      data-team-sidebar-shortcut={hint ? '' : undefined}
      className={cn(ROW_BUTTON, child && 'pl-6', current && ROW_CURRENT, lit && TEAM_ROW_LIT_CLASS)}
    >
      <SidebarTeamAgentRow
        row={row}
        look={look}
        showPr
        now={now}
        since={since}
        child={child}
        lines={{
          activity: sidebarTeamRowActivity(row),
          // Why the lead's account: with several Claude accounts the owner must see which one it runs on.
          extra: leadBranch === undefined ? account : null
        }}
        actionSlot={actions ? (current ? 'always' : 'hover') : null}
        plainLeadBranch={leadBranch}
      />
    </button>
  )
  return (
    <div {...rowProps} className="group/row relative">
      {hint ? (
        <Tooltip>
          <TooltipTrigger asChild>{button}</TooltipTrigger>
          <TooltipContent side="right" sideOffset={6} className="flex flex-col gap-1">
            {hint}
          </TooltipContent>
        </Tooltip>
      ) : (
        button
      )}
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
  groups,
  look,
  now,
  selectedPaneKey,
  machines,
  onSelectLead,
  onSelectMember
}: {
  lead: TeamLeadCard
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
  const onlyHere = groups.length === 1 && groups[0].key === 'local'
  const openTaskPage = useAppStore((s) => s.openTaskPage)
  // Why no heading: the header above already names the team; a second "Team 0" said it twice (ORCA-1783).
  return (
    <section data-team-sidebar-section="team" className="pt-1.5">
      <div className="flex flex-col px-1">
        <AgentRowButton
          row={{ role: 'lead', card: lead }}
          look={look}
          now={now}
          current={selectedPaneKey === lead.paneKey}
          child={false}
          onSelect={onSelectLead}
          leadBranch={teamSidebarLeadBranch(lead.branch, leadOnMain)}
          hint={
            goToLead.some((item) => item.combo) || lead.account?.email ? (
              <LeadHint shortcuts={goToLead} account={lead.account?.email ?? null} />
            ) : null
          }
        />
        {memberCount === 0 ? (
          <p
            data-team-sidebar-no-agents=""
            // Why wrap: at 220 px a one-line row cut "No agents yet" short beside its action.
            className="flex min-w-0 flex-wrap items-center gap-x-1.5 px-3 py-1.5 text-xs text-muted-foreground"
          >
            <span>{translate('teamPanel.tabs.team.emptyTitle', 'No agents yet')}</span>
            <Button
              type="button"
              variant="link"
              size="xs"
              data-team-sidebar-start-work=""
              className="h-auto shrink-0 px-0 text-xs"
              onClick={() => openTaskPage()}
            >
              {translate('teamSidebar.add.fromTicket', 'Start from a ticket')}
            </Button>
          </p>
        ) : null}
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
      </div>
    </section>
  )
}

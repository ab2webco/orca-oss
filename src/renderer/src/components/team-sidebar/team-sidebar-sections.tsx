import { TEAM_ROW_LIT_CLASS, useTeamSceneHoverRow } from '@/components/team-scene/team-scene-hit'
import React from 'react'
import { useAgentHomePaneKey } from './team-sidebar-lead-home'
import { Folder } from 'lucide-react'
import { cn } from '@/lib/utils'
import { translate } from '@/i18n/i18n'
import { useShortcutKeyComboDetails, type ShortcutKeyComboDetails } from '@/hooks/useShortcutLabel'
import { ShortcutKeyCombo } from '@/components/ShortcutKeyCombo'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { GameOwnerQuestionCard } from '@/components/game-inbox/GameOwnerQuestionCard'
import { SidebarTeamAgentRow } from '@/components/sidebar/SidebarTeamAgentRow'
import { sidebarTeamRowActivity } from '@/components/sidebar/sidebar-team-row-lines'
import {
  useSidebarTeamRowSince,
  type SidebarTeamRow
} from '@/components/sidebar/sidebar-team-roster'
import type { GamePanelLook } from '../../../../shared/orchestrator-game-panel'
import type {
  GameOwnerQuestion,
  GameOwnerReply
} from '../../../../shared/orchestrator-game-owner-questions'
import type { TeamLeadCard, TeamMachine } from '../../../../shared/team-panel-model-types'
import type { TeamSidebarHostGroup, TeamSidebarProject } from './team-sidebar-model'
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
  count?: number
  /** The section's shortcuts: the first one's keys at the right, every one named in its tooltip. */
  shortcuts?: readonly SectionShortcut[]
}): React.JSX.Element {
  const shown = shortcuts.filter(
    (item): item is { combo: ShortcutKeyComboDetails; title: string } => item.combo !== undefined
  )
  return (
    <h3 className="flex items-center gap-1.5 px-3 pb-1 pt-3 text-xs font-medium text-muted-foreground">
      <span className="truncate">{title}</span>
      {count !== undefined ? <span className="tabular-nums">{count}</span> : null}
      {shown.length > 0 ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <span data-team-sidebar-shortcut="" className="ml-auto shrink-0">
              <ShortcutKeys combo={shown[0].combo} />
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
      ) : null}
    </h3>
  )
}

/** Names "go to the lead" and its keys on the lead's own row, not on a section header. */
export function TeamLeadShortcutTooltip({
  children
}: {
  children: React.ReactElement
}): React.JSX.Element {
  const [leadKeys] = useShortcutKeyComboDetails('team.goToLead')
  if (!leadKeys) {
    return children
  }
  return (
    <Tooltip>
      <TooltipTrigger asChild>{children}</TooltipTrigger>
      <TooltipContent side="top" sideOffset={4} className="flex items-center gap-3">
        {translate('teamSidebar.shortcut.lead', 'Go to the lead')}
        <ShortcutKeys combo={leadKeys} />
      </TooltipContent>
    </Tooltip>
  )
}

export function TeamSidebarNeedsYou({
  questions,
  onAnswer
}: {
  questions: readonly GameOwnerQuestion[]
  onAnswer: (id: string, reply: GameOwnerReply) => Promise<void>
}): React.JSX.Element | null {
  const [answerKeys] = useShortcutKeyComboDetails('team.answerNeedsYou')
  const [nextKeys] = useShortcutKeyComboDetails('team.nextNeedsYou')
  if (questions.length === 0) {
    return null
  }
  return (
    <section data-team-sidebar-section="needs-you">
      <TeamSidebarSectionLabel
        title={translate('auto.components.game-inbox.GameOwnerQuestionCard.needsYou', 'Needs you')}
        count={questions.length}
        shortcuts={[
          {
            combo: answerKeys,
            title: translate('teamSidebar.shortcut.answer', 'Answer the first question')
          },
          {
            combo: nextKeys,
            title: translate('teamSidebar.shortcut.next', 'Next member needing you')
          }
        ]}
      />
      <div className="flex flex-col gap-2 px-2">
        {questions.map((question) => (
          <GameOwnerQuestionCard
            key={question.id}
            question={question}
            placeholder={translate('teamSidebar.needsYou.placeholder', 'Answer')}
            needsYou
            onAnswer={(reply) => onAnswer(question.id, reply)}
          />
        ))}
      </div>
    </section>
  )
}

function AgentRowButton({
  row,
  look,
  now,
  current,
  child,
  onSelect,
  actions = null
}: {
  row: SidebarTeamRow
  look: GamePanelLook
  now: number
  current: boolean
  child: boolean
  onSelect: () => void
  /** One-click actions shown on hover, focus and selection; a sibling, since a button cannot nest one. */
  actions?: React.ReactNode
}): React.JSX.Element {
  const since = useSidebarTeamRowSince(row)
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
      className={cn(ROW_BUTTON, child && 'pl-6', current && ROW_CURRENT, lit && TEAM_ROW_LIT_CLASS)}
    >
      <SidebarTeamAgentRow
        row={row}
        look={look}
        showPr
        now={now}
        since={since}
        child={child}
        lines={{ activity: sidebarTeamRowActivity(row), extra: null }}
        actionSlot={actions ? (current ? 'always' : 'hover') : null}
      />
    </button>
  )
  return (
    <div {...rowProps} className="group/row relative">
      {row.role === 'lead' ? <TeamLeadShortcutTooltip>{button}</TeamLeadShortcutTooltip> : button}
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
  showLead,
  groups,
  look,
  now,
  selectedPaneKey,
  machines,
  onSelectLead,
  onSelectMember
}: {
  lead: TeamLeadCard
  /** False when the Leads block above already lists this lead. */
  showLead: boolean
  groups: readonly TeamSidebarHostGroup[]
  look: GamePanelLook
  now: number
  selectedPaneKey: string | null
  /** The hosts' readings, for each host heading's load. */
  machines: readonly TeamMachine[]
  onSelectLead: () => void
  onSelectMember: (paneKey: string, worktreeId: string | null) => void
}): React.JSX.Element {
  const memberCount = groups.reduce((sum, group) => sum + group.members.length, 0)
  const homePaneKey = useAgentHomePaneKey()
  return (
    <section data-team-sidebar-section="team">
      <TeamSidebarSectionLabel
        title={translate('teamSidebar.rail.team', 'Team')}
        count={memberCount}
      />
      <div className="flex flex-col px-1">
        {showLead ? (
          <AgentRowButton
            row={{ role: 'lead', card: lead }}
            look={look}
            now={now}
            current={selectedPaneKey === lead.paneKey}
            child={false}
            onSelect={onSelectLead}
          />
        ) : null}
        {memberCount === 0 ? (
          <p className="px-3 py-2 text-xs text-muted-foreground">
            {translate('teamPanel.tabs.team.emptyTitle', 'No agents yet')}
          </p>
        ) : null}
        {groups.map((group) => (
          <div key={group.key} data-team-sidebar-host={group.key} className="flex flex-col">
            <TeamSidebarHostHeader
              group={group}
              machine={teamMachineOfGroup(group.key, machines)}
            />
            {group.members.map((card) => (
              <AgentRowButton
                key={card.paneKey}
                row={{ role: 'member', card }}
                look={look}
                now={now}
                current={selectedPaneKey === card.paneKey}
                child
                onSelect={() => onSelectMember(card.paneKey, card.worktreeId)}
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

export function TeamSidebarProjects({
  projects,
  selectedRepoId,
  onSelect
}: {
  projects: readonly TeamSidebarProject[]
  selectedRepoId: string | null
  onSelect: (project: TeamSidebarProject) => void
}): React.JSX.Element {
  return (
    <section data-team-sidebar-section="projects">
      <TeamSidebarSectionLabel
        title={translate('teamSidebar.projects.title', 'Projects')}
        count={projects.length}
      />
      <div className="flex flex-col px-1">
        {projects.map((project) => {
          const current = selectedRepoId !== null && project.repoIds.includes(selectedRepoId)
          return (
            <button
              key={project.key}
              type="button"
              data-team-sidebar-project={project.repoId}
              data-current={current ? 'true' : undefined}
              onClick={() => onSelect(project)}
              className={cn(
                ROW_BUTTON,
                'flex min-h-7 items-center gap-2 py-1 text-[12.5px]',
                current && ROW_CURRENT
              )}
            >
              <Folder className="mt-0.5 size-3.5 shrink-0 self-start text-muted-foreground" />
              <span className="flex min-w-0 flex-1 flex-col">
                <span className="truncate font-medium text-foreground">{project.name}</span>
                {project.hosts.length > 0 ? (
                  <span
                    data-team-sidebar-project-hosts=""
                    className="truncate text-[11px] text-muted-foreground"
                  >
                    {project.hosts.map((host) => `${host.label} ${host.count}`).join(' · ')}
                  </span>
                ) : null}
              </span>
              <span className="shrink-0 self-start text-[11px] tabular-nums text-muted-foreground">
                {project.workspaceCount}
              </span>
            </button>
          )
        })}
      </div>
    </section>
  )
}

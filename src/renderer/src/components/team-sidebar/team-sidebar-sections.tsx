import React from 'react'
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
import { TeamStatusMark } from '@/components/team-panel/TeamStatusMark'
import type { GamePanelLook } from '../../../../shared/orchestrator-game-panel'
import type {
  GameOwnerQuestion,
  GameOwnerReply
} from '../../../../shared/orchestrator-game-owner-questions'
import type { TeamLeadCard } from '../../../../shared/team-panel-model-types'
import type { TeamSidebarHostGroup, TeamSidebarProject } from './team-sidebar-model'
import { TeamSidebarMemberActions } from './TeamSidebarMemberActions'

export const ROW_BUTTON =
  'relative w-full rounded-md px-2 text-left transition-colors hover:bg-worktree-sidebar-foreground/8 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-worktree-sidebar-ring'
export const ROW_CURRENT = 'bg-worktree-sidebar-accent text-worktree-sidebar-accent-foreground'

export function TeamSidebarSectionLabel({
  title,
  count,
  shortcut
}: {
  title: string
  count?: number
  /** A keyboard shortcut for the section: its keys at the right, named in a tooltip. */
  shortcut?: { combo: ShortcutKeyComboDetails | undefined; title: string }
}): React.JSX.Element {
  return (
    <h3 className="flex items-center gap-1.5 px-3 pb-1 pt-3 text-xs font-medium text-muted-foreground">
      <span className="truncate">{title}</span>
      {count !== undefined ? <span className="tabular-nums">{count}</span> : null}
      {shortcut?.combo ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <span data-team-sidebar-shortcut="" className="ml-auto shrink-0">
              <ShortcutKeyCombo
                keys={shortcut.combo.keys}
                doubleTap={shortcut.combo.doubleTap}
                keyCapClassName="min-w-4 px-1 py-0 text-[10px] shadow-none"
              />
            </span>
          </TooltipTrigger>
          <TooltipContent side="top" sideOffset={4}>
            {shortcut.title}
          </TooltipContent>
        </Tooltip>
      ) : null}
    </h3>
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
  if (questions.length === 0) {
    return null
  }
  return (
    <section data-team-sidebar-section="needs-you">
      <TeamSidebarSectionLabel
        title={translate('auto.components.game-inbox.GameOwnerQuestionCard.needsYou', 'Needs you')}
        count={questions.length}
        shortcut={{
          combo: answerKeys,
          title: translate('teamSidebar.shortcut.answer', 'Answer the first question')
        }}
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
  return (
    <div className="group/row relative">
      <button
        type="button"
        data-team-sidebar-agent={row.card.paneKey}
        data-current={current ? 'true' : undefined}
        onClick={onSelect}
        className={cn(ROW_BUTTON, child && 'pl-6', current && ROW_CURRENT)}
      >
        <SidebarTeamAgentRow
          row={row}
          look={look}
          showPr
          now={now}
          since={since}
          child={child}
          lines={{ activity: sidebarTeamRowActivity(row), extra: null }}
        />
      </button>
      {actions ? (
        <div
          className={cn(
            'absolute right-1 top-[3px] rounded-md border border-worktree-sidebar-border bg-worktree-sidebar px-0.5',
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
  onSelectLead: () => void
  onSelectMember: (paneKey: string, worktreeId: string | null) => void
}): React.JSX.Element {
  const memberCount = groups.reduce((sum, group) => sum + group.members.length, 0)
  const [nextKeys] = useShortcutKeyComboDetails('team.nextNeedsYou')
  const [leadKeys] = useShortcutKeyComboDetails('team.goToLead')
  return (
    <section data-team-sidebar-section="team">
      <TeamSidebarSectionLabel
        title={translate('teamSidebar.rail.team', 'Team')}
        count={memberCount}
        shortcut={
          groups.some((group) =>
            group.members.some((card) => card.needsYou || card.status === 'attention')
          )
            ? {
                combo: nextKeys,
                title: translate('teamSidebar.shortcut.next', 'Next member needing you')
              }
            : { combo: leadKeys, title: translate('teamSidebar.shortcut.lead', 'Go to the lead') }
        }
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
            <div className="flex items-center gap-1.5 px-2 pb-0.5 pt-2 text-[11px] text-muted-foreground">
              <TeamStatusMark status={group.reachable ? 'idle' : 'risk'} />
              <span className="truncate">{group.label}</span>
              {group.reachable ? null : (
                <span>{translate('teamSidebar.host.offline', 'Offline')}</span>
              )}
              <span className="ml-auto tabular-nums">{group.members.length}</span>
            </div>
            {group.members.map((card) => (
              <AgentRowButton
                key={card.paneKey}
                row={{ role: 'member', card }}
                look={look}
                now={now}
                current={selectedPaneKey === card.paneKey}
                child
                onSelect={() => onSelectMember(card.paneKey, card.worktreeId)}
                actions={<TeamSidebarMemberActions card={card} offline={!group.reachable} />}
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

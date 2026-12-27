import React from 'react'
import { ChevronRight } from 'lucide-react'
import { cn } from '@/lib/utils'
import { translate } from '@/i18n/i18n'
import { StatusDot } from '@/components/StatusDot'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import { TEAM_ROW_LIT_CLASS, useTeamSceneHoverRow } from '@/components/team-scene/team-scene-hit'
import { teamAgeLabel, teamAgeText } from '@/components/team-panel/team-card-text'
import type { TeamStatus } from '../../../../shared/team-panel-model-types'
import { AgentAvatar } from './AgentAvatar'
import { ROW_BUTTON, ROW_CURRENT } from './team-sidebar-row-classes'
import { teamSidebarTeamCountsText, type TeamSidebarTeamCounts } from './team-sidebar-teams'

export type TeamSidebarTeamRowProps = {
  /** The project name: the team's title and its saved open or closed choice. */
  projectName: string
  /** The lead's name after the project; null leaves it out. */
  leadName: string | null
  face: { characterKey: string | null; name: string; status: TeamStatus | null; dot: boolean }
  /** The lead's state line; null when nothing was read. */
  state: string | null
  /** Another host's name, or that the host is offline; null on this computer. */
  note: string | null
  since: number | null
  now: number
  counts: TeamSidebarTeamCounts
  current: boolean
  open: boolean
  onToggle: () => void
  onSelect: () => void
  /** The select button's data attributes, which tests and the Go to lead walk read. */
  selectData: Record<`data-${string}`, string>
  /** The scene highlight key: `lead` for the open team, none for another project's. */
  sceneKey: string | null
  hint?: React.ReactNode
  /** The team's members, drawn under the row while it is open. */
  children?: React.ReactNode
}

function Counts({ counts }: { counts: TeamSidebarTeamCounts }): React.JSX.Element | null {
  const text = teamSidebarTeamCountsText(counts)
  if (text === null) {
    return null
  }
  return (
    <span
      data-team-row-part="counts"
      title={text}
      aria-label={text}
      className="flex shrink-0 items-center gap-1.5 text-[11px] tabular-nums text-muted-foreground"
    >
      {counts.working > 0 ? (
        <span className="flex items-center gap-0.5">
          <StatusDot tone="info" glyph="spinner" />
          {counts.working}
        </span>
      ) : null}
      {counts.needsYou > 0 ? (
        <span className="flex items-center gap-0.5 text-agent-question-text">
          <StatusDot tone="attention" glyph="question" />
          {counts.needsYou}
        </span>
      ) : null}
    </span>
  )
}

/**
 * One lead's team in the Team list, the same row for every project: face, project, lead, state,
 * last activity and who works or needs the person. The chevron opens its members; the row opens
 * the lead's chat (ORCA-1783).
 */
export function TeamSidebarTeamRow(props: TeamSidebarTeamRowProps): React.JSX.Element {
  const { projectName, leadName, face, state, note, since, now, counts, current, open } = props
  const { lit, rowProps } = useTeamSceneHoverRow<HTMLDivElement>(props.sceneKey ?? '')
  const shownLit = props.sceneKey !== null && lit
  const ageLabel = since !== null ? teamAgeLabel(since, now) : undefined
  const toggleLabel = open
    ? translate('teamSidebar.teams.hide', "Hide {{project}}'s team", { project: projectName })
    : translate('teamSidebar.teams.show', "Show {{project}}'s team", { project: projectName })
  const line = [state, note].filter((part): part is string => Boolean(part)).join(' · ')
  const button = (
    <button
      type="button"
      {...props.selectData}
      data-current={current ? 'true' : undefined}
      data-team-card-lit={shownLit ? '' : undefined}
      data-team-sidebar-shortcut={props.hint ? '' : undefined}
      onClick={props.onSelect}
      className={cn(
        ROW_BUTTON,
        'flex min-w-0 flex-1 flex-col py-0.5 pl-1',
        current && ROW_CURRENT,
        shownLit && TEAM_ROW_LIT_CLASS
      )}
    >
      <span className="flex h-6 w-full min-w-0 items-center gap-[7px] text-[12.5px]">
        <AgentAvatar
          who={{ role: 'lead', key: 'lead', characterKey: face.characterKey, name: face.name }}
          status={face.status ?? 'idle'}
          size={20}
          dot={face.dot && face.status !== null}
        />
        <span className="flex min-w-0 flex-1 items-baseline overflow-hidden">
          <b data-team-row-part="project" className="min-w-0 truncate font-medium text-foreground">
            {projectName}
          </b>
          {leadName ? (
            <span
              data-team-row-part="name"
              className="ml-1.5 min-w-0 shrink-[2] truncate text-[11.5px] text-muted-foreground"
            >
              {leadName}
            </span>
          ) : null}
        </span>
        <span
          data-team-row-part="age"
          title={ageLabel}
          aria-label={ageLabel}
          className="shrink-0 text-[11px] tabular-nums text-muted-foreground"
        >
          {since !== null ? teamAgeText(since, now) : null}
        </span>
      </span>
      {line || counts.working > 0 || counts.needsYou > 0 ? (
        <span className="-mt-1 flex w-full min-w-0 items-center gap-2 pl-[27px] text-[11.5px] leading-4">
          <span data-team-row-part="act" className="min-w-0 flex-1 truncate text-muted-foreground">
            {line}
          </span>
          <Counts counts={counts} />
        </span>
      ) : null}
    </button>
  )
  return (
    <div data-team-sidebar-team={projectName} data-open={open ? 'true' : 'false'}>
      <div
        {...(props.sceneKey !== null ? rowProps : {})}
        className="group/row relative flex min-w-0 items-start"
      >
        <button
          type="button"
          data-team-sidebar-team-toggle=""
          aria-expanded={open}
          aria-label={toggleLabel}
          title={toggleLabel}
          onClick={props.onToggle}
          className="mt-[5px] grid size-4 shrink-0 place-items-center rounded-sm text-muted-foreground transition-colors hover:bg-worktree-sidebar-foreground/8 hover:text-foreground focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-worktree-sidebar-ring"
        >
          <ChevronRight
            className={cn('size-3.5 transition-transform duration-150', open && 'rotate-90')}
            aria-hidden
          />
        </button>
        {props.hint ? (
          <Tooltip>
            <TooltipTrigger asChild>{button}</TooltipTrigger>
            <TooltipContent side="right" sideOffset={6} className="flex flex-col gap-1">
              {props.hint}
            </TooltipContent>
          </Tooltip>
        ) : (
          button
        )}
      </div>
      {open && props.children ? (
        <div data-team-sidebar-team-members="" className="flex flex-col">
          {props.children}
        </div>
      ) : null}
    </div>
  )
}

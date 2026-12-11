import React from 'react'
import { ChevronRight, CircleHelp, GitMerge } from 'lucide-react'
import { translate } from '@/i18n/i18n'
import { cn } from '@/lib/utils'
import { teamQueueEntriesOf } from '@/components/team-panel/team-panel-queue-section'
import type { TeamPanelGameModel } from '../../../../shared/team-panel-model-types'
import { useTeamInboxRead } from './team-inbox-parts'
import { openLeadInbox, openLeadTab } from './team-sidebar-lead-home'

const LINE =
  'mx-1 flex min-w-0 items-center gap-2 rounded-md px-2 py-1.5 text-left text-xs hover:bg-accent focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring'

/** One line while something waits for the person; Bandeja holds the questions themselves (ORCA-1652). */
export function AgentHomeNeedsYouLine({
  team
}: {
  team: TeamPanelGameModel
}): React.JSX.Element | null {
  const { needsCount } = useTeamInboxRead(team)
  if (needsCount === 0) {
    return null
  }
  return (
    <button
      type="button"
      data-agent-home-needs-you-line=""
      onClick={() => openLeadInbox(team.lead, 'pending')}
      className={LINE}
    >
      <CircleHelp aria-hidden className="size-3.5 shrink-0 text-destructive" />
      <span className="min-w-0 flex-1 truncate font-medium text-destructive">
        {needsCount === 1
          ? translate('teamSidebar.agent.needsYouOne', '1 needs you')
          : translate('teamSidebar.agent.needsYouMany', '{{count}} need you', {
              count: needsCount
            })}
      </span>
      <ChevronRight aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
    </button>
  )
}

/** One line while PRs wait to merge; their order lives in the PRs tab. */
export function AgentHomeQueueLine({
  team
}: {
  team: TeamPanelGameModel
}): React.JSX.Element | null {
  const queue = teamQueueEntriesOf(team)
  const next = queue.find((entry) => entry.position === 1) ?? queue[0] ?? null
  if (!next) {
    return null
  }
  return (
    <button
      type="button"
      data-agent-home-queue-line=""
      onClick={() => openLeadTab(team.lead, 'agent-prs')}
      className={cn(LINE, 'mt-1')}
    >
      <GitMerge aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
      <span className="min-w-0 flex-1 truncate text-foreground">
        {translate('teamSidebar.agent.queueLine', 'Queued: {{count}} · next {{pr}}', {
          count: queue.length,
          pr: next.label
        })}
      </span>
      <ChevronRight aria-hidden className="size-3.5 shrink-0 text-muted-foreground" />
    </button>
  )
}

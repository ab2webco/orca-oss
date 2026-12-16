import React, { useMemo } from 'react'
import { CircleHelp, Network } from 'lucide-react'
import { cn } from '@/lib/utils'
import { translate } from '@/i18n/i18n'
import {
  useOpenGameOwnerQuestionCount,
  useOtherGameInboxGroups
} from '@/components/game-inbox/use-other-game-inbox-groups'
import type { GameOwnerQuestion } from '../../../../shared/orchestrator-game-owner-questions'
import { ROW_BUTTON, ROW_CURRENT } from './team-sidebar-sections'
import { useTeamSidebarStore } from './team-sidebar-store'
import { closeTeamsOverview, openTeamsOverview } from './teams-home-open'

const askedAt = (question: GameOwnerQuestion): number => Date.parse(question.askedAt) || 0

/** Other projects' open questions on every host, the one waiting longest first. */
export function useOtherProjectQuestions(): GameOwnerQuestion[] {
  const groups = useOtherGameInboxGroups()
  return useMemo(
    () => groups.flatMap((group) => group.questions).sort((a, b) => askedAt(a) - askedAt(b)),
    [groups]
  )
}

/**
 * The way into All teams: shown once there is more than one team, or another project waits on the
 * person, so a single project's sidebar stays as it was (ORCA-1783).
 */
export function TeamSidebarOverviewRow({ teams }: { teams: number }): React.JSX.Element | null {
  const open = useTeamSidebarStore((s) => s.overview)
  const asks = useOpenGameOwnerQuestionCount()
  const othersAsk = useOtherProjectQuestions().length > 0
  if (teams < 2 && !othersAsk && !open) {
    return null
  }
  return (
    <div className="px-2 pt-2">
      <button
        type="button"
        data-team-sidebar-overview=""
        aria-pressed={open}
        onClick={open ? closeTeamsOverview : openTeamsOverview}
        className={cn(ROW_BUTTON, 'flex h-8 items-center gap-2 text-[13px]', open && ROW_CURRENT)}
      >
        <Network className="size-3.5 shrink-0 text-muted-foreground" aria-hidden="true" />
        <span className="min-w-0 flex-1 truncate font-medium text-foreground">
          {translate('teamsHome.title', 'All teams')}
        </span>
        {asks > 0 ? (
          <span
            data-team-sidebar-overview-asks={asks}
            className="flex shrink-0 items-center gap-1 text-[11.5px] font-medium text-destructive"
          >
            <CircleHelp className="size-3.5" aria-hidden="true" />
            {asks === 1
              ? translate('teamSidebar.agent.needsYouOne', '1 needs you')
              : translate('teamSidebar.agent.needsYouMany', '{{count}} need you', { count: asks })}
          </span>
        ) : (
          <span className="shrink-0 text-[11.5px] tabular-nums text-muted-foreground">{teams}</span>
        )}
      </button>
    </div>
  )
}

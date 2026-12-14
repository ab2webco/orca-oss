import React from 'react'
import { ArrowLeft, ChevronRight } from 'lucide-react'
import { translate } from '@/i18n/i18n'
import { Button } from '@/components/ui/button'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip'
import type { TeamLeadCard } from '../../../../shared/team-panel-model-types'
import { selectTeamSidebarRow } from './team-sidebar-follow'

/** Back to the lead's Home, with the left selection moving to the lead as well. */
export function backToLeadHome(lead: Pick<TeamLeadCard, 'paneKey' | 'worktreeId'>): void {
  selectTeamSidebarRow({ kind: 'lead', paneKey: lead.paneKey, worktreeId: lead.worktreeId })
}

/** A member's way back: Back, then the lead's name as a crumb and the member's own name. */
export function AgentHomeBreadcrumb({
  lead,
  name,
  onBack,
  crumb
}: {
  lead: Pick<TeamLeadCard, 'paneKey' | 'worktreeId' | 'name'>
  name: string
  /** The way back when it is not the lead's Home, as from the lead's own page. */
  onBack?: () => void
  /** The crumb before the name; the lead's name by default. */
  crumb?: string
}): React.JSX.Element {
  const back = onBack ?? (() => backToLeadHome(lead))
  const crumbText = crumb ?? lead.name
  const backLabel = translate('teamSidebar.agent.back', 'Back to {{name}}', { name: crumbText })
  return (
    <nav
      data-agent-home-breadcrumb=""
      aria-label={translate('teamSidebar.agent.breadcrumb', 'Breadcrumb')}
      className="flex min-w-0 items-center gap-1 px-2 pt-2 text-xs text-muted-foreground"
    >
      <Tooltip>
        <TooltipTrigger asChild>
          <Button
            type="button"
            variant="ghost"
            size="icon-xs"
            data-agent-home-back=""
            aria-label={backLabel}
            onClick={back}
          >
            <ArrowLeft className="size-3.5" />
          </Button>
        </TooltipTrigger>
        <TooltipContent side="bottom">{backLabel}</TooltipContent>
      </Tooltip>
      <button
        type="button"
        onClick={back}
        className="max-w-[45%] truncate rounded px-0.5 hover:text-foreground focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-ring"
      >
        {crumbText}
      </button>
      <ChevronRight aria-hidden className="size-3 shrink-0" />
      <span aria-current="page" className="min-w-0 truncate text-foreground">
        {name}
      </span>
    </nav>
  )
}
